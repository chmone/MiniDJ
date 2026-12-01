# MiniDJ Preview Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Five follow-ups from the preview: MiniDJ lets go when Windows sleeps and takes hold again on wake; a route Windows remembers from a crash or power cut is cleared before the cable goes on (with the silence measured on the runner before and after); Setup's cable switch-off has a time limit of its own; an engine restart keeps the music settings; the compact HUD and the tray tooltip show the music status.

**Architecture:** All decisions stay in the existing units: `RoutingManager` (src/main/routing.ts) gains `suspend()`/`resume()` and clears remembered routes inside `takeHold()`; a small `attachSleep()` connects Electron's `powerMonitor` to it; the guard's timeout clock becomes Windows' unbiased interrupt time, which leaves out sleep. The engine configuration carries the last music settings into a new engine window. The status text moves to `src/shared/status.ts` so the tray can use it. Setup runs the helper through `nsExec` with time limits. The runner gets a `test gaps` helper command that measures silences in 20 ms windows.

**Tech Stack:** As before: Electron 45.5.0, TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0, Rust helper (`windows` 0.61, `wasapi` 0.27), NSIS through electron-builder 26.18.0, GitHub Actions `windows-latest`.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md` (sections 5 "Closing and removing", 7 "Staying out of the way when MiniDJ is not running", 8). The follow-ups themselves are the owner's list of 2026-11-30, quoted in each task. Earlier plans: `2026-11-27-minidj-core.md`, `2026-11-27-minidj-windows.md` (read their amendments).

## Global Constraints

- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy. After MiniDJ stops by any means, a routed app must be audible on the normal device within five seconds.
- The cable is switched on only while MiniDJ is running and its audio is flowing; apps are routed to it only while the engine hears the cable (`ok` or `silent`).
- Test hooks only in test mode (`MINIDJ_TEST=1`), in the app and in the helper.
- App tests launch through `tests/support/launch.ts`, never rely on less than about 2 s of timing margin, and close the app in `finally`.
- Listener addresses and the user's name never appear in the app's state, logs or files (the log already writes the home folder as `~`).
- The repository is public: never commit the VB-CABLE package, the cloudflared program or `.superpowers/`.
- Documents for the owner and friends are in plain words. Runner results go in `docs/windows-proofs.md` with their run numbers.
- No pull request, no public release. Commit after every task with the attribution lines from the session instructions. Never mention a model name in code, comments, docs or test names.
- Everything in `src/` must still run and pass on Linux with the helper absent or faked; nothing may import a Windows-only module at load time.

## Review Focus

1. **A wake with no sleep before it, or two sleeps in a row** (Electron can repeat events, and Modern Standby may skip `suspend`). Expected: no extra let-go, no take-hold before the engine flows, nothing stuck "waking". Pinned in Task 4 (`routing.test.ts`, `sleep.test.ts`).
2. **The PC sleeps before the let-go has finished** (the helper calls are cut off). Expected: on wake the resume waits for the let-go to end; a cable that may still be on is switched off before anything else; the guard, whose clock stopped while asleep, does not switch the cable off just because it slept. Pinned in Task 4 (`sleep.test.ts` and the guard's awake clock).
3. **The session list fails just before the cable goes on.** Expected: taking hold goes on (the clearing is best effort), the failure is logged once. Pinned in Task 2.
4. **An engine configuration whose music settings are garbage** (NaN, strings, out of range, missing). Expected: each bad field falls back to its default; the engine starts. Pinned in Task 5.
5. **The longest status text in the compact view** (`AUDIO STOPPED · RESTART MINIDJ`), **and the tray tooltip's length** (Windows cuts tooltips at 127 characters). Expected: the text fits inside the compact window; every tooltip is under 128 characters. Pinned in Task 3.

## File Structure

```
native/helper/src/dsp.rs            window_levels, Timeline::window_levels, Timeline start time   (Task 1)
native/helper/src/cli.rs            `test gaps`                                                    (Task 1)
native/helper/src/win/listen.rs     gaps()                                                         (Task 1)
native/helper/src/win/stream.rs     record() marks when the stream started                         (Task 1)
native/helper/src/win/guard.rs      the awake clock                                                (Task 4)
native/helper/src/testhooks.rs      stall_ms(): the cable switch-off stall, test mode only         (Task 6)
native/helper/src/win/mod.rs        dispatch of `test gaps`; the stall before `audio cable off`     (Tasks 1, 6)
tests/support/gaps.ts               longestSilence()                                               (Task 1)
src/main/routing.ts                 clear remembered routes in takeHold; suspend/resume; waking    (Tasks 2, 4)
src/main/sleep.ts                   attachSleep()                                                  (Task 4)
src/shared/status.ts                statusText and friends, moved from the HUD's format.ts         (Task 3)
src/main/tray.ts                    trayToolTip()                                                  (Task 3)
src/renderer/hud/Hud.tsx            compact status line                                            (Task 3)
src/main/hudPlacement.ts            compact size 240×154                                           (Task 3)
src/shared/state.ts                 MusicState.fadedOut; RoutingState.waking                       (Tasks 4, 5)
src/engine/protocol.ts              MusicSettings in EngineConfig                                  (Task 5)
src/dsp/musicChannel.ts             start from MusicSettings                                       (Task 5)
installer/minidj.nsh                helper calls with time limits                                  (Task 6)
tests/windows/e2e-machine.ps1       Install -StallCableOffMs                                       (Task 6)
.github/workflows/windows.yml       new tests in the lists; the stalled upgrade step               (Tasks 1, 4, 6)
README.md docs/preview-checklist.md docs/windows-proofs.md                                         (Task 7)
```

---

### Task 1: Measure the silence after a crash, on the runner

The owner: "After a crash or power cut, clear the routes Windows remembers before switching the cable on, so Spotify doesn't move onto the cable before MiniDJ is listening. Measure the silence on the runner before and after." This task builds the measurement and runs it on today's behaviour, so that the first runner run after it gives the "before" figure. Task 2 changes the behaviour.

**Files:**
- Modify: `native/helper/src/dsp.rs`, `native/helper/src/cli.rs`, `native/helper/src/win/listen.rs`, `native/helper/src/win/stream.rs`, `native/helper/src/win/mod.rs`
- Create: `tests/support/gaps.ts`, `tests/unit/support/gaps.test.ts`
- Modify: `tests/app/windows-e2e.spec.ts`, `.github/workflows/windows.yml`

**Interfaces:**
- Produces (Rust): `pub fn window_levels(samples: &[f32], hz: f32, rate: f32, window: usize) -> Vec<f32>` in `dsp.rs`: the tone's level (`tone_db`) in each whole window of `window` frames, in order, each rounded to 0.1 dB; a trailing partial window is left out; empty when `window` is 0. `Timeline::window_levels(&self, hz: f32, window_ms: u32) -> Vec<f32>` (window = `round(window_ms × rate / 1000)` frames). `Timeline::mark_started(&mut self, unix_ms: u64)` and `Timeline::started_at_ms(&self) -> u64` (0 until marked); `stream::record` marks it with the wall clock (ms since 1970) right after `IAudioClient::Start`.
- Produces (CLI): `test gaps (--capture <text> | --loopback <text>) --hz <hz> --seconds <s> [--window-ms <ms>]` → `Command::Gaps { source: Source, hz: f32, seconds: f32, window_ms: u32 }`; `--window-ms` defaults to 20 and must be a whole number from 5 to 1000. It prints `{"startedAtMs": <u64>, "windowMs": <u32>, "toneDb": [<f32>, …]}`: window `i` covers `[startedAtMs + i·windowMs, startedAtMs + (i+1)·windowMs)`.
- Produces (TS, `tests/support/gaps.ts`): `export interface GapRecording { startedAtMs: number; windowMs: number; toneDb: number[] }` and `export function longestSilence(r: GapRecording, o: { fromMs: number; heardDb?: number }): { startMs: number; lengthMs: number; heardAgain: boolean } | null` — the longest run of consecutive windows that start at or after `fromMs` and in which the tone is not heard (level at or below `heardDb`, default `-45`); `startMs` is the run's first window's start (ms since 1970), `lengthMs` the run's windows × `windowMs`, `heardAgain` whether a heard window follows it. The first of equally long runs wins. `null` when the tone is heard in every window from `fromMs` on.
- Produces (e2e spec): `playerCopy(name: string): string` — copies the job's helper to `<tmp>/<name without .exe>/<name>` and returns that path; `tonePlayerCopy()` becomes `playerCopy(TONE_EXE)`. `CRASH_EXE = 'minidj-e2e-crash.exe'`. `const CRASH_SILENCE_LIMIT_MS = 15000` (Task 2 lowers it).

- [ ] **Step 1: Write the failing Rust tests** (in the existing `#[cfg(test)]` modules)

```rust
// dsp.rs
#[test] fn window_levels_find_a_hole_in_a_tone() {
  let mut x = tone(0, 48000); x[19200..33600].iter_mut().for_each(|s| *s = 0.0); // 300 ms of silence from 400 ms
  let w = window_levels(&x, 440.0, 48000.0, 960);
  assert_eq!(w.len(), 50);
  for i in [0, 10, 19, 36, 49] { assert!((w[i] + 12.0).abs() < 0.6, "window {i}: {}", w[i]); }
  for i in 21..34 { assert!(w[i] < -70.0, "window {i}: {}", w[i]); }
  assert!(window_levels(&x, 440.0, 48000.0, 0).is_empty());
  assert_eq!(window_levels(&x[..1000], 440.0, 48000.0, 960).len(), 1);
  assert_eq!(w[0], (w[0] * 10.0).round() / 10.0);
}
#[test] fn a_timeline_reports_its_windows_and_when_it_started() {
  let mut t = Timeline::new(1.0, 48000.0); packets(&mut t, 0, 48000);
  assert_eq!(t.started_at_ms(), 0); t.mark_started(1_764_470_000_123); assert_eq!(t.started_at_ms(), 1_764_470_000_123);
  let w = t.window_levels(440.0, 20); assert_eq!(w.len(), 50); assert!(w.iter().all(|&l| (l + 12.0).abs() < 0.6));
}
// cli.rs
#[test] fn parses_test_gaps() {
  assert_eq!(parse(&["test", "gaps", "--loopback", "Scream", "--hz", "440", "--seconds", "45"]), Ok(Command::Gaps { source: Source::Loopback("Scream".into()), hz: 440.0, seconds: 45.0, window_ms: 20 }));
  assert_eq!(parse(&["test", "gaps", "--capture", "CABLE Output", "--hz", "440", "--seconds", "2", "--window-ms", "10"]), Ok(Command::Gaps { source: Source::Capture("CABLE Output".into()), hz: 440.0, seconds: 2.0, window_ms: 10 }));
  for bad in ["0", "4", "1001", "x", "-20", "20.5"] { assert!(parse(&["test", "gaps", "--loopback", "S", "--hz", "440", "--seconds", "2", "--window-ms", bad]).is_err(), "{bad}"); }
  assert!(parse(&["test", "gaps", "--hz", "440", "--seconds", "2"]).is_err());
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd native/helper && cargo test` — Expected: compile errors (`window_levels`, `mark_started`, `Command::Gaps` not defined).

- [ ] **Step 3: Implement** `window_levels`, the `Timeline` additions, the `Command::Gaps` parse (reuse the `--capture`/`--loopback` handling of `test listen`), `listen::gaps` (find the device as `run` does, record with `stream::record`, print the JSON above), the start mark in `stream::record`, and the dispatch in `win/mod.rs`.

- [ ] **Step 4: Run** `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc` — Expected: all pass, the Windows check compiles.

- [ ] **Step 5: Write the failing TS test** `tests/unit/support/gaps.test.ts`

```ts
import { expect, test } from 'vitest';
import { longestSilence, type GapRecording } from '../../support/gaps';
const rec = (levels: number[], startedAtMs = 1000): GapRecording => ({ startedAtMs, windowMs: 20, toneDb: levels });
const heard = (n: number) => Array(n).fill(-12); const quiet = (n: number) => Array(n).fill(-200);
test('the longest run of quiet windows after a moment, and whether the tone came back', () => {
  expect(longestSilence(rec([...heard(10), ...quiet(5), ...heard(10)]), { fromMs: 1000 })).toEqual({ startMs: 1200, lengthMs: 100, heardAgain: true });
  expect(longestSilence(rec([...heard(2), ...quiet(3), ...heard(2), ...quiet(6), ...heard(1)]), { fromMs: 1000 })).toEqual({ startMs: 1140, lengthMs: 120, heardAgain: true });
  expect(longestSilence(rec([...heard(4), ...quiet(4)]), { fromMs: 1000 })).toEqual({ startMs: 1080, lengthMs: 80, heardAgain: false });
  expect(longestSilence(rec(heard(20)), { fromMs: 1000 })).toBeNull();
});
test('windows before the moment do not count, and -45 dB is not heard', () => {
  expect(longestSilence(rec([...quiet(10), ...heard(5)]), { fromMs: 1100 })).toEqual({ startMs: 1100, lengthMs: 100, heardAgain: true });
  expect(longestSilence(rec([...quiet(10), ...heard(5)]), { fromMs: 1210 })).toBeNull();
  expect(longestSilence(rec([-12, -45, -44.9, -12]), { fromMs: 1000 })).toEqual({ startMs: 1020, lengthMs: 20, heardAgain: true });
  expect(longestSilence(rec([-12, -60, -12]), { fromMs: 1000, heardDb: -70 })).toBeNull();
  expect(longestSilence(rec([-12, Number.NaN, -12]), { fromMs: 1000 })).toEqual({ startMs: 1020, lengthMs: 20, heardAgain: true });
});
```

- [ ] **Step 6: Run** `npx vitest run tests/unit/support/gaps.test.ts` — Expected: FAIL, module not found. **Implement** `tests/support/gaps.ts` (a window starting at `startedAtMs + i·windowMs` counts when that is `>= fromMs`; a level that is not a number counts as not heard). **Run again** — Expected: PASS.

- [ ] **Step 7: Add the runner test** to `tests/app/windows-e2e.spec.ts`, after "a routed app plays through MiniDJ, and survives MiniDJ being killed", with `playerCopy` replacing the body of `tonePlayerCopy` and `import { longestSilence, type GapRecording } from '../support/gaps';` at the top:

```ts
// The owner's follow-up: MiniDJ killed while it holds the cable leaves the routed app's route in Windows'
// memory. The next MiniDJ switches the cable on, and Windows moves the app onto it at once, whether or not
// MiniDJ is listening yet. This measures the silence the app then has on the speakers, in 20 ms windows,
// from a recording that starts before the new MiniDJ does. Its figure goes in docs/windows-proofs.md.
test('after MiniDJ is killed, the next MiniDJ takes the routed app back with only a short silence', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(240000);
  const player = playerCopy(CRASH_EXE);
  const tone = spawn(player, ['test', 'tone', '--hz', '440', '--seconds', '220'], { windowsHide: true });
  const env = { MINIDJ_ROUTED_APPS: CRASH_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' };
  let first: AppHandle | null = null; let second: AppHandle | null = null;
  try {
    say(`test tone (${player}) started: ${await toneStarted(tone)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    first = await launchApp({ executablePath: exe, env }); const a = first;
    await expect.poll(async () => (await engineNow(a))?.input.status, { timeout: 30000 }).toBe('ok');
    await expect.poll(() => probe440(a), { timeout: 15000 }).toBeGreaterThan(-45);
    await a.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70); await a.dispatch({ id: 'music_mute', phase: 'down' });
    const kill = spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    say(`taskkill /F /T /IM MiniDJ.exe: exit ${kill.status}`); expect(kill.status).toBe(0);
    await expect.poll(cableStateJob, { timeout: 5000 }).toBe('disabled');
    await expect.poll(() => onScreamJob(440), { timeout: 10000 }).toBeGreaterThan(-45);
    await a.waitForExit();
    // The measurement: a recording of Scream from before the new MiniDJ starts until well after it hears the tone.
    const recording = runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '45', '--window-ms', '20'], 90000, jobHelper);
    await sleep(1500);
    const launchedAt = Date.now();
    second = await launchApp({ executablePath: exe, env }); const b = second;
    await expect.poll(async () => (await routingNow(b)).holding, { timeout: 30000 }).toBe(true);
    await expect.poll(() => probe440(b), { timeout: 30000 }).toBeGreaterThan(-45);
    say(`the new MiniDJ heard the tone ${Date.now() - launchedAt} ms after its launch began`);
    const r = await recording;
    expect(r.status).toBe(0);
    const s = longestSilence(r.json as GapRecording, { fromMs: launchedAt });
    say(`the longest silence on Scream after the launch began: ${s ? `${s.lengthMs} ms, starting ${s.startMs - launchedAt} ms after it${s.heardAgain ? '' : ', and the tone was not heard again before the recording ended'}` : 'none'}`);
    expect(s?.heardAgain ?? true).toBe(true);
    expect(s?.lengthMs ?? 0).toBeLessThan(CRASH_SILENCE_LIMIT_MS);
    // Through MiniDJ: muted, Scream is silent.
    await b.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    await b.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeGreaterThan(-45);
    const exited = b.waitForExit(); await b.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    const logFile = join(b.userData, 'minidj.log');
    say(`the new MiniDJ's log:\n${existsSync(logFile) ? readFileSync(logFile, 'utf8').trim() : '(none)'}`);
    second = null; await b.close();
  } finally {
    await closeLeftOpen(second); await closeLeftOpen(first);
    // The player's route is not left in Windows' memory for the tests after this one.
    runHelper(['audio', 'route', 'clear', '--exe', CRASH_EXE], jobHelper);
    tone.kill();
  }
});
```

- [ ] **Step 8: Update the workflow.** In `.github/workflows/windows.yml`, job `e2e`: `timeout-minutes: 60` → `90`; step "Test the installed app" `timeout-minutes: 25` → `35` and its comment's "about 19 minutes" → "about 23 minutes"; in "Check which tests ran" add `$crash = 'after MiniDJ is killed, the next MiniDJ takes the routed app back with only a short silence'` and put `$crash` after `$killed` in the `fresh` and `preinstalled` lists; `declined` skips `9` instead of `8`.

- [ ] **Step 9: Verify** `npm run typecheck && npm test && cd native/helper && cargo test` — Expected: all pass. The runner test runs only on Windows; it is skipped on Linux (`npx playwright test --config playwright.e2e.config.ts --list` lists it).

- [ ] **Step 10: Commit** — `git add native/helper tests/support/gaps.ts tests/unit/support/gaps.test.ts tests/app/windows-e2e.spec.ts .github/workflows/windows.yml && git commit -m "Measure on the runner how long a routed app is silent when MiniDJ starts after a crash"`

---

### Task 2: Clear the routes Windows remembers before the cable goes on

**Files:**
- Modify: `src/main/routing.ts`, `tests/unit/main/routing.test.ts`, `tests/app/routing.spec.ts`, `tests/app/windows-e2e.spec.ts`

**Interfaces:**
- Consumes: `AudioCtl.sessions()`, `AudioCtl.routeClear(pid)` (src/main/helper/audioCtl.ts).
- Produces: in `RoutingManager.takeHold()`, after the first `avoidCableDefaults()` has found a fallback and before `cableOn()`: the running routed apps' routes are cleared (one `routeClear` per routed pid in `sessions()`), and when there were any, `events` is told exactly ``cleared the routes Windows remembers for ${exes.join(', ')} before switching the cable on`` (each exe once, as the session reports it). Best effort: a `sessions()` or `routeClear()` that fails is `report()`ed (logged once per message) and taking hold goes on. Every take-hold does this, not only the first after a crash (ruling R0.2).

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/main/routing.test.ts`

```ts
test('taking hold clears the routes Windows remembers for the routed apps before the cable goes on', async () => {
  const f = new Fake(); f.sessionsNow = [spotify(), { ...spotify(), pid: 11, exe: 'chrome.exe' }]; const events: string[] = [];
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => 0, events: (t) => { events.push(t); } });
  await m.start();
  expect(f.order.slice(0, f.order.indexOf('on'))).toEqual(['status', 'avoid', 'sessions', 'clear 10']);
  expect(events).toContain('cleared the routes Windows remembers for Spotify.exe before switching the cable on');
  expect(events.indexOf('cleared the routes Windows remembers for Spotify.exe before switching the cable on')).toBeLessThan(events.indexOf('took hold of the cable: MiniDJ started'));
});
test('with no routed app running, nothing is cleared and nothing is told', async () => {
  const f = new Fake(); f.sessionsNow = [{ ...spotify(), pid: 11, exe: 'chrome.exe' }]; const events: string[] = [];
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => 0, events: (t) => { events.push(t); } });
  await m.start();
  expect(f.calls).toEqual(['on', 'full']); expect(events.some((e) => e.startsWith('cleared'))).toBe(false);
});
test('a session list that fails before the cable goes on is logged once, and taking hold goes on', async () => {
  class Broken extends Fake { failSessions = 2; override async sessions(): Promise<SessionInfo[]> { if (this.failSessions-- > 0) throw new Error('sessions broke'); return super.sessions(); } }
  const f = new Broken(); f.sessionsNow = [spotify()]; const log: string[] = []; const { m, at } = makeWith(f, { log }); await m.start();
  expect(m.state.holding).toBe(true); expect(f.calls).toEqual(['on', 'full']);
  // The first poll's list fails too; the next one, a poll later, routes Spotify.
  await at(0, eng(true)); expect(f.calls).not.toContain('set 10'); await at(2000, eng(true)); expect(f.calls).toContain('set 10');
  expect(log.filter((l) => l.includes('sessions broke'))).toHaveLength(1);
});
```

These existing tests take hold while Spotify's session is listed, so each of their call lists gains `'clear 10'` before `'on'` and changes in nothing else: "start switches the cable on and routes the chosen apps" (`['clear 10', 'on', 'full', 'set 10']`), "a long silence with microphone access granted throughout never lets go", "an unknown microphone answer while holding does not let go, whether the input is ok or silent", "a cable that Windows remembers as the default is moved back before anything is routed to it", "the cable becoming the default while holding is moved back within one poll" (each `['clear 10', 'on', 'full', 'set 10']`), and "an input stuck starting while holding lets go after five seconds, and clears a route Windows remembered" (`['clear 10', 'on', 'full']`, then `['clear 10', 'on', 'full', 'clear 10', 'off']`). Any other assertion that fails only because `'clear <pid>'` now comes first is updated the same way and named in the report.

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/routing.test.ts` — Expected: the three new tests and the six updated ones FAIL.

- [ ] **Step 3: Implement** a private `clearRemembered(): Promise<void>` in `RoutingManager`, called from `takeHold()` where the Interfaces block says; it also stores the list in `lastSessions`.

- [ ] **Step 4: Run** `npx vitest run tests/unit/main/routing.test.ts` — Expected: PASS.

- [ ] **Step 5: Write the failing app test** in `tests/app/routing.spec.ts` (the fake helper already remembers routes: a `routed` session plays on the cable while it is on)

```ts
test('a route Windows remembered from a crash is cleared before the cable goes on, and Spotify is routed only once MiniDJ hears the cable', async () => {
  const f = fake(); writeFileSync(f.state, JSON.stringify({ ...f.read(), sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true, routed: true }] }));
  const h = await launchApp({ env: f.env });
  try {
    await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 15000 }).toBe(true);
    const calls = (f.read().calls as string[][]).map((c) => c.join(' '));
    const cleared = calls.indexOf('audio route clear --pid 10'), on = calls.indexOf('audio cable on'), set = calls.indexOf('audio route set --pid 10');
    expect(cleared).toBeGreaterThanOrEqual(0); expect(on).toBeGreaterThan(cleared); expect(set).toBeGreaterThan(on);
  } finally { await h.close(); }
});
```

- [ ] **Step 6: Run** `npm run build && xvfb-run -a npx playwright test tests/app/routing.spec.ts` — Expected: PASS (the new test fails against the code before Step 3; check that by stashing `src/main/routing.ts` once if in doubt).

- [ ] **Step 7: Tighten the runner test.** In `tests/app/windows-e2e.spec.ts`: `CRASH_SILENCE_LIMIT_MS = 3000`, and after the new MiniDJ's log is printed:

```ts
const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
const cleared = log.indexOf(`Routing: cleared the routes Windows remembers for ${CRASH_EXE} before switching the cable on`);
expect(cleared, 'the new MiniDJ cleared the remembered route').toBeGreaterThanOrEqual(0);
expect(log.indexOf('Routing: took hold of the cable', cleared)).toBeGreaterThan(cleared);
```

- [ ] **Step 8: Verify** `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app` — Expected: all pass.

- [ ] **Step 9: Commit** — `git commit -am "Clear the routes Windows remembers before switching the cable on"` (add `tests/app/routing.spec.ts` if new).

---

### Task 3: The music status in the compact HUD and the tray tooltip

The owner: "Show the music status (PLAYING, NO CABLE, MIC BLOCKED…) in the compact HUD and in the tray icon's tooltip."

**Files:**
- Create: `src/shared/status.ts`
- Modify: `src/renderer/hud/format.ts`, `src/renderer/hud/Hud.tsx`, `src/main/hudPlacement.ts`, `src/main/tray.ts`
- Test: `tests/unit/main/tray.test.ts`, `tests/unit/main/hudPlacement.test.ts`, `tests/app/hud.spec.ts`

**Interfaces:**
- Produces: `src/shared/status.ts` exports `StatusText`, `ENGINE_STOPPED_TEXT`, `statusText(s: AppState): StatusText` (moved unchanged from `format.ts`, with the routing table they use); `format.ts` re-exports all three, so every import of them keeps working.
- Produces: `trayToolTip(s: AppState): string` in `src/main/tray.ts` = `` `MiniDJ · ${statusText(s)}` ``. `createTray` sets it at once and again on every `'app'` event whose tooltip differs from the last one set.
- Produces: `HUD_SIZES.compact` = `{ width: 240, height: 154 }`. The compact layout gains a third rule at `y = 130` and a status line: `statusText` at `x = 13`, centred on `y = 142`, 11 px, in the same colour as the large view's (`STATUS_COLOUR`), `data-testid="status-text"` (the large view's line keeps that id; only one is drawn at a time).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/tray.test.ts
import { trayToolTip } from '../../../src/main/tray';
const playing = (): AppState => ({ ...state(true), engine: { seq: 1, audioFlowing: true, input: { status: 'ok', label: 'CABLE Output', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } } });
test('the tooltip says what the music is doing', () => {
  expect(trayToolTip(state(true))).toBe('MiniDJ · STARTING');
  expect(trayToolTip(playing())).toBe('MiniDJ · PLAYING');
  expect(trayToolTip({ ...playing(), routing: { cable: 'absent', holding: false, apps: [], problem: 'no-cable' } })).toBe('MiniDJ · NO CABLE');
  expect(trayToolTip({ ...playing(), routing: { cable: 'off', holding: false, apps: [], problem: 'mic-blocked' } })).toBe('MiniDJ · MIC BLOCKED');
  expect(trayToolTip({ ...playing(), engineStopped: true })).toBe('MiniDJ · AUDIO STOPPED · RESTART MINIDJ');
});
test('every tooltip fits in the 127 characters Windows shows', () => {
  for (const problem of [null, 'helper-missing', 'helper-blocked', 'no-cable', 'no-speakers', 'not-following', 'mic-blocked', 'no-guard', 'not-set-up'] as const) {
    expect(trayToolTip({ ...playing(), engineStopped: true, routing: { cable: 'off', holding: false, apps: [], problem } }).length).toBeLessThan(128);
    expect(trayToolTip({ ...playing(), routing: { cable: 'off', holding: false, apps: [], problem } }).length).toBeLessThan(128);
  }
});
```

(`fadedOut` arrives in Task 5; until then leave it out of `playing()` and add it there. `state()` here is the file's existing helper; type it as `AppState`.)

In `tests/unit/main/hudPlacement.test.ts` the compact size becomes 240×154, with the bottom edges kept: `{ x: 1920 + 24, y: 1440 - 154 - 70, width: 240, height: 154 }`; `resizeKeepingCorner({ x: 1530, y: 704, width: 366, height: 306 }, 'compact', 'bottom-right', one[0]!)` → `{ x: 1656, y: 856, width: 240, height: 154 }`; and its reverse starts from `{ x: 24, y: 856, width: 240, height: 154 }` (still → `{ x: 24, y: 704, width: 366, height: 306 }`). In `tests/app/hud.spec.ts` the two `[240, 132]` become `[240, 154]`, and add:

```ts
// at the top of the file, as in engine.spec.ts: a test signal for the fake microphone, so that the music reads PLAYING
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);

test('the compact view shows the music status, and every status fits inside it', async () => {
  const h = await launchApp({ fakeCapture: wav }); const hud = await h.windowByPath('/hud/');
  try {
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`); await pause(3300);
    for (const [problem, text] of [['not-following', 'CHECK OUTPUT'], ['no-cable', 'NO CABLE'], ['mic-blocked', 'MIC BLOCKED'], ['helper-blocked', 'HELPER LOST']] as const) {
      await h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" } }; s.routing = { ...s.routing, problem: ${JSON.stringify(problem)} }; ${HUD}.webContents.send("ui:state", s); })()`);
      await expect(hud.getByTestId('status-text')).toHaveText(text);
    }
    await h.main(`(() => { const s = __minidj.bus.appState; s.engineStopped = true; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(hud.getByTestId('status-text')).toHaveText('AUDIO STOPPED · RESTART MINIDJ');
    const box = (await hud.getByTestId('status-text').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(11); expect(box.x + box.width).toBeLessThanOrEqual(240 - 11);
    await hud.screenshot({ path: 'test-results/hud-compact-status.png' });
  } finally { await h.close(); }
});
```

(`HUD`, `ENGINE` and `pause` are the file's existing helpers.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/main` and `npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts` — Expected: the new and changed tests FAIL.

- [ ] **Step 3: Implement** the move to `src/shared/status.ts`, `trayToolTip` and its use in `createTray`, the compact size and the compact status line.

- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app` — Expected: all pass. Look at `test-results/hud-compact-status.png`: the line sits under the filter row, inside the panel.

- [ ] **Step 5: Commit** — `git commit -am "Show the music status in the compact HUD and in the tray icon's tooltip"` (add the new files).

---

### Task 4: Let go when Windows sleeps, take hold again on wake

The owner: "Let go when Windows goes to sleep and take hold again on wake, so Spotify isn't left playing directly for a few seconds after waking." Today nothing happens at sleep; on wake the guard may find a beat older than its timeout and switch the cable off, and MiniDJ notices only at the guard client's next check (up to 5 s), then waits again before taking hold. Now MiniDJ lets go itself before sleep (routes cleared, cable off) and takes hold again once it has woken and its engine flows; the guard's timeout clock stops while the machine sleeps, so it never acts just because it slept (ruling R0.1).

**Files:**
- Modify: `src/main/routing.ts`, `src/shared/state.ts`, `src/shared/status.ts`, `src/main/index.ts`, `native/helper/Cargo.toml`, `native/helper/src/win/guard.rs`, `tests/app/windows-e2e.spec.ts`, `.github/workflows/windows.yml`
- Create: `src/main/sleep.ts`, `tests/unit/main/sleep.test.ts`, `tests/app/sleep.spec.ts`
- Test: `tests/unit/main/routing.test.ts`, `tests/unit/renderer/format.test.ts`

**Interfaces:**
- Produces: `RoutingState.waking?: true` — present from `suspend()` until the first take-hold attempt after `resume()` (successful or refused), and dropped when routing is switched off, no guard watches, or `stop()` is called.
- Produces: `RoutingManager.suspend(): Promise<void>` — through `exclusive()`: if holding, lets go with the reason `Windows is going to sleep` (routes cleared, then cable off); otherwise switches off a cable that is or may be on. Then the manager is asleep (a new `Released` kind, `'asleep'`): every tick only retries a switch-off that failed, takes nothing, and names no problem. A second `suspend()` while asleep does nothing. `start()` while asleep marks the manager started but does not take hold.
- Produces: `RoutingManager.resume(): Promise<void>` — through `exclusive()`; nothing unless asleep. Take-hold is then due once `now ≥ resume time + RETAKE_AFTER_MS` and the engine has passed audio for `RETAKE_AFTER_MS`, with the other rules as for `released === 'engine'`; its reason is `Windows has woken up`.
- Produces: `attachSleep(power: PowerEvents, routing: SleepRouting, events?: (text: string) => void): void` in `src/main/sleep.ts`, with `interface PowerEvents { on(event: 'suspend' | 'resume', listener: () => void): unknown }` and `type SleepRouting = Pick<RoutingManager, 'suspend' | 'resume'>`. On `'suspend'` it tells `events` `Windows is going to sleep` and calls `routing.suspend()`; on `'resume'` it tells `Windows has woken up` and calls `routing.resume()` only after the last `suspend()` has settled. Never throws (a rejection is logged with `console.warn`).
- Produces: `statusText` returns `'STARTING'` while `s.routing.waking`, right after the `engineStopped` check.
- Produces (Rust): `fn awake_ms() -> u64` in `win/guard.rs` — `QueryUnbiasedInterruptTime` in milliseconds (needs the `Win32_System_WindowsProgramming` feature); `watch()` measures its timeout with it instead of `Instant`, so time asleep or hibernating is not counted.
- Wiring (index.ts `routeThroughCable`): `attachSleep(powerMonitor, routing, o.events)`; the log lines therefore read `Routing: Windows is going to sleep` and `Routing: Windows has woken up`.

- [ ] **Step 1: Write the failing unit tests**

```ts
// tests/unit/main/routing.test.ts
test('going to sleep lets go (route cleared, then cable off) and stays let go, naming no problem, until the wake', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  expect(f.calls).toContain('set 10'); f.calls.length = 0;
  await m.suspend();
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state).toMatchObject({ cable: 'off', holding: false, apps: [], problem: null, waking: true });
  for (let t = 500; t <= 60000; t += 500) await at(t, eng(true));
  expect(f.calls).toEqual(['clear 10', 'off']); expect(m.state.waking).toBe(true);
  await m.suspend(); expect(f.calls).toEqual(['clear 10', 'off']);
});
test('after the wake it takes hold once a second has passed and the engine has flowed for a second', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true));
  await m.suspend(); await at(100000, eng(false)); await m.resume();
  await at(100500, eng(true)); expect(f.cable).toBe('off');
  await at(101400, eng(true)); expect(f.cable).toBe('off');
  await at(101600, eng(true)); expect(f.cable).toBe('on'); expect(m.state.holding).toBe(true); expect(m.state.waking).toBeUndefined();
});
test('a wake with no sleep before it changes nothing', async () => {
  const f = new Fake(); f.sessionsNow = [spotify()]; const { m, at } = make(f); await m.start(); await at(0, eng(true)); f.calls.length = 0;
  await m.resume(); for (let t = 500; t <= 5000; t += 500) await at(t, eng(true));
  expect(f.calls).toEqual([]); expect(m.state).toMatchObject({ holding: true }); expect(m.state.waking).toBeUndefined();
});
test('while asleep a switch-off that failed is tried again on every tick', async () => {
  class Stubborn extends Fake { failOff = 2; override async cableOff() { if (this.failOff-- > 0) { this.calls.push('off'); throw new Error('off failed'); } return super.cableOff(); } }
  const f = new Stubborn(); const { m, at } = makeWith(f); await m.start(); await at(0, eng(true));
  await m.suspend(); expect(f.cable).toBe('on');
  await at(500, eng(true)); expect(f.cable).toBe('on'); await at(1000, eng(true)); expect(f.cable).toBe('off');
  expect(m.state).toMatchObject({ holding: false, cable: 'off', problem: null, waking: true });
});
test('a sleep before routing has started keeps it from taking hold until the wake', async () => {
  const f = new Fake(); const { m, at } = make(f); await m.suspend(); await m.start();
  await at(0, eng(true)); await at(5000, eng(true)); expect(f.calls).not.toContain('on');
  await m.resume(); await at(6100, eng(true)); expect(f.cable).toBe('on');
});
test('the take-hold after a wake says why', async () => {
  const f = new Fake(); const events: string[] = []; let t = 0;
  const m = new RoutingManager(f, { routedApps: () => ['spotify.exe'], enabled: () => true, now: () => t, events: (e) => { events.push(e); } });
  await m.start(); m.onEngine(eng(true)); await m.suspend(); t = 1000; await m.resume(); t = 2100; m.onEngine(eng(true)); await m.tick();
  expect(events).toContain('let go of the cable: Windows is going to sleep'); expect(events).toContain('took hold of the cable: Windows has woken up');
});

// tests/unit/main/sleep.test.ts
import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { attachSleep } from '../../../src/main/sleep';
test('sleep lets go, and the wake comes only after the let-go has finished', async () => {
  const power = new EventEmitter(); const order: string[] = []; let finish!: () => void;
  const routing = { suspend: vi.fn(() => { order.push('suspend'); return new Promise<void>((r) => { finish = () => { order.push('suspended'); r(); }; }); }), resume: vi.fn(async () => { order.push('resume'); }) };
  const events: string[] = []; attachSleep(power, routing, (e) => events.push(e));
  power.emit('suspend'); power.emit('resume');
  await new Promise((r) => setTimeout(r, 10)); expect(order).toEqual(['suspend']);
  finish(); await vi.waitFor(() => expect(order).toEqual(['suspend', 'suspended', 'resume']));
  expect(events).toEqual(['Windows is going to sleep', 'Windows has woken up']);
});
test('a wake with no sleep before it still asks routing to resume, and a failing routing does not throw', async () => {
  const power = new EventEmitter(); const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const routing = { suspend: vi.fn(async () => { throw new Error('helper gone'); }), resume: vi.fn(async () => {}) };
  attachSleep(power, routing);
  power.emit('resume'); await vi.waitFor(() => expect(routing.resume).toHaveBeenCalledTimes(1));
  power.emit('suspend'); power.emit('suspend'); power.emit('resume');
  await vi.waitFor(() => expect(routing.resume).toHaveBeenCalledTimes(2)); expect(routing.suspend).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalled(); warn.mockRestore();
});

// tests/unit/renderer/format.test.ts (its own `app` and `engine` helpers)
test('after a wake, before MiniDJ has taken hold, the HUD says STARTING', () => {
  const waking = (s: AppState): AppState => ({ ...s, routing: { ...s.routing, holding: false, waking: true } });
  expect(statusText(waking(app(engine({}, {}, { status: 'missing' }))))).toBe('STARTING');
  expect(statusText(app(engine({}, {}, { status: 'missing' })))).toBe('NO INPUT');
  expect(statusText({ ...waking(app(engine())), engineStopped: true })).toBe('AUDIO STOPPED · RESTART MINIDJ');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/routing.test.ts tests/unit/main/sleep.test.ts tests/unit/renderer/format.test.ts` — Expected: FAIL (`suspend`, `resume`, `attachSleep` missing).

- [ ] **Step 3: Implement** `suspend()`, `resume()`, the `'asleep'` handling at the top of `step()` (after the missing-helper check, before the routing-off check), `waking` in `publish()`, `src/main/sleep.ts`, the `STARTING` rule, and the wiring in `routeThroughCable` (`import { powerMonitor } from 'electron'`).

- [ ] **Step 4: Run** the same tests — Expected: PASS. Then `npm test` — Expected: all pass.

- [ ] **Step 5: Write the failing app test** `tests/app/sleep.spec.ts`

```ts
import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
const fake = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) }; };
const routed = (f: ReturnType<typeof fake>) => () => f.read().sessions[0].deviceId as string;
test('Windows going to sleep gives Spotify back to the speakers, and waking takes it back through MiniDJ', async () => {
  const f = fake(); const h = await launchApp({ env: f.env });
  try {
    await expect.poll(routed(f), { timeout: 15000 }).toContain('cable');
    await h.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend'); });
    await expect.poll(() => f.read().cable, { timeout: 5000 }).toBe('off'); expect(routed(f)()).toBe('spk');
    await expect.poll(async () => (await h.main<{ routing: { waking?: boolean } }>('__minidj.bus.appState')).routing.waking, { timeout: 5000 }).toBe(true);
    await new Promise((r) => setTimeout(r, 3000)); expect(f.read().cable).toBe('off');
    const guards = (f.read().guardEnds ?? []) as string[]; expect(guards).toEqual([]);
    await h.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
    await expect.poll(() => f.read().cable, { timeout: 10000 }).toBe('on');
    await expect.poll(routed(f), { timeout: 10000 }).toContain('cable');
    // The log is written in the background: wait for its last line, then read the others.
    const log = () => readFileSync(join(h.userData, 'minidj.log'), 'utf8');
    await expect.poll(log, { timeout: 5000 }).toContain('Routing: took hold of the cable: Windows has woken up');
    expect(log()).toContain('Routing: Windows is going to sleep'); expect(log()).toContain('Routing: let go of the cable: Windows is going to sleep');
    expect(log()).toContain('Routing: Windows has woken up');
  } finally { await h.close(); }
});
```

(The guard is not touched by sleep: `guardEnds` stays empty while the app runs.)

- [ ] **Step 6: Run** `npm run build && xvfb-run -a npx playwright test tests/app/sleep.spec.ts` — Expected: PASS.

- [ ] **Step 7: The guard's awake clock.** Add `"Win32_System_WindowsProgramming"` to the `windows` features in `native/helper/Cargo.toml`; in `guard.rs` add `awake_ms()` and use it in `watch()`; add a Windows-only test in `guard.rs`:

```rust
#[cfg(test)] mod tests { use super::*;
  #[test] fn the_awake_clock_counts_milliseconds() { let t0 = awake_ms(); std::thread::sleep(std::time::Duration::from_millis(300)); let dt = awake_ms() - t0; assert!((250..=600).contains(&dt), "{dt}"); }
}
```

Run: `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc` — Expected: passes on Linux (the test is Windows-only, as the module is) and compiles for Windows. The CI `windows` job runs it, and the runner proofs P9 to P12 show the guard's timeouts unchanged.

- [ ] **Step 8: The runner test** in `tests/app/windows-e2e.spec.ts`, after the crash test, with `SLEEP_EXE = 'minidj-e2e-sleep.exe'` and a helper `guardsWatching(beatFile: string): number[]` (the process ids of `minidj-helper.exe` processes whose command line has `guard watch`, `--foreground` and `beatFile`, compared without regard to case, read with `Get-CimInstance Win32_Process` through `powershell`):

```ts
// The owner's follow-up: MiniDJ lets go when Windows goes to sleep, and takes hold again on wake. A runner
// cannot sleep, so Electron's own sleep and wake events are sent to the installed app; what MiniDJ then
// does with the cable, the routes and the guard is the real thing. Real sleep is on the owner's checklist.
test('Windows going to sleep lets go of the cable, and waking takes the routed app back', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(180000);
  const player = playerCopy(SLEEP_EXE);
  const tone = spawn(player, ['test', 'tone', '--hz', '440', '--seconds', '170'], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    say(`test tone (${player}) started: ${await toneStarted(tone)}`);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: SLEEP_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' } }); const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70); await app.dispatch({ id: 'music_mute', phase: 'down' });
    const beatFile = join(app.userData, 'guard.beat'); const guards = guardsWatching(beatFile); say(`guards watching: ${guards.join(', ')}`); expect(guards).toHaveLength(1);
    const sleptAt = Date.now();
    await app.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend'); });
    await expect.poll(cableStateJob, { timeout: 5000 }).toBe('disabled'); const offMs = Date.now() - sleptAt;
    await expect.poll(() => onScreamJob(440), { timeout: 8000 }).toBeGreaterThan(-45); const backMs = Date.now() - sleptAt;
    say(`after the sleep event: the cable read off at ${offMs} ms, and the tone was heard on Scream in a recording that ended at ${backMs} ms`);
    expect(offMs).toBeLessThan(5000); expect(backMs).toBeLessThan(5000);
    await expect.poll(() => hudStatus(app), { timeout: 5000 }).toBe('STARTING');
    await sleep(3000); expect(cableStateJob()).toBe('disabled');
    expect(guardsWatching(beatFile)).toEqual(guards);
    const wokeAt = Date.now();
    await app.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
    await expect.poll(async () => (await routingNow(app)).holding, { timeout: 15000 }).toBe(true); const holdMs = Date.now() - wokeAt;
    await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45); const heardMs = Date.now() - wokeAt;
    say(`after the wake event: MiniDJ held the cable at ${holdMs} ms and heard the tone at ${heardMs} ms`);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeGreaterThan(-45);
    const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(cableState()).toBe('disabled');
    h = null; await app.close();
  } finally { await closeLeftOpen(h); tone.kill(); }
});
```

In the workflow's "Check which tests ran" add `$sleep = 'Windows going to sleep lets go of the cable, and waking takes the routed app back'` after `$crash` in the `fresh` and `preinstalled` lists; `declined` skips `10`. The "Test the installed app" comment's sum becomes "about 26 minutes".

- [ ] **Step 9: Verify** `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app && cd native/helper && cargo test` — Expected: all pass.

- [ ] **Step 10: Commit** — `git add -A src tests native .github && git commit -m "Let go when Windows goes to sleep and take hold again on wake"`

---

### Task 5: Keep the music settings when the engine is restarted

The owner: "Keep the EQ, filter and volume when the sound engine is restarted, instead of resetting them." Ruling R0.3: mute, clutch and the clutch fade are kept too, so a restart changes nothing the user set.

**Files:**
- Modify: `src/shared/state.ts`, `src/dsp/musicChannel.ts`, `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/worklet.ts`, `src/engine/host.ts`, `src/main/index.ts`
- Test: `tests/unit/engine/config.test.ts`, `tests/unit/dsp/musicChannel.test.ts`, `tests/app/engine.spec.ts` (and the three test files that build a `MusicState`: add `fadedOut: false`)

**Interfaces:**
- Produces: `MusicState.fadedOut: boolean` (the clutch fade, `music_clutch_fade`, is down).
- Produces: in `src/engine/protocol.ts`, `export type MusicSettings = Pick<MusicState, 'gainDb' | 'eqLowDb' | 'eqMidDb' | 'eqHighDb' | 'filterPos' | 'filterOn' | 'muted' | 'clutched' | 'fadedOut'>`, `export function musicSettingsOf(m: MusicState): MusicSettings`, and `EngineConfig.music: MusicSettings | null`. `parseEngineConfig` reads `music` field by field: a number must be finite and is clamped to its range (gain −60 to +12, each EQ −12 to +12, filter position −12 to +12); a wrong or missing field takes its starting value (0, `filterOn` true, the switches false); a `music` that is not an object is `null`.
- Produces: `new MusicChannel(sampleRate: number, feel: Feel, start?: MusicSettings | null)` — every value and switch starts where `start` says, with no glide (a muted channel is silent from its first frame); `state()` then reports exactly `start` (plus the peaks). `EngineCore({ sampleRate, feel, music })` passes it on; the worklet reads `processorOptions.music`; `startEngine(bridge, { inputMatch, feel, music, testMode })` gives each new worklet node the latest music settings the core reported (so a rebuilt node keeps them too), the first one `music`.
- Wiring (index.ts): the main process keeps `musicSettingsOf()` of the last engine state that had one, and `keptEngineWindow({ inputMatch, feel, music, testMode }, …)` passes it, `null` before any.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/engine/config.test.ts
test('the music settings a new engine starts with are read field by field', () => {
  const music = { gainDb: -4, eqLowDb: 3.84, eqMidDb: -1.92, eqHighDb: 12, filterPos: -3, filterOn: false, muted: true, clutched: true, fadedOut: true };
  expect(parseEngineConfig(JSON.stringify({ music })).music).toEqual(music);
  expect(parseEngineConfig(JSON.stringify({ music: { gainDb: 40, eqLowDb: -99, eqMidDb: 'x', eqHighDb: null, filterPos: Number.NaN, filterOn: 'yes', muted: 1 } })).music)
    .toEqual({ gainDb: 12, eqLowDb: -12, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, muted: false, clutched: false, fadedOut: false });
  expect(parseEngineConfig(JSON.stringify({ music: 'loud' })).music).toBeNull();
  expect(parseEngineConfig(JSON.stringify({})).music).toBeNull();
  expect(parseEngineConfig(undefined).music).toBeNull();
});

// tests/unit/dsp/musicChannel.test.ts (its own `SR`, `make`, `run`, `tap` and `level` helpers)
test('a channel started from saved settings reports them and sounds as one turned there', () => {
  const saved = { gainDb: -4, eqLowDb: 0, eqMidDb: 0, eqHighDb: 3.84, filterPos: -3, filterOn: true, muted: false, clutched: false, fadedOut: false };
  const restored = new MusicChannel(SR, DEFAULT_FEEL, saved);
  expect(restored.state()).toMatchObject(saved);
  const turned = make(); tap(turned, 'music_down', 2); tap(turned, 'high_up', 2); tap(turned, 'filter_down', 3); run(turned, 1);
  expect(Math.abs(level(restored, 0.5) - level(turned, 0.5))).toBeLessThan(0.05);
});
test('a channel started muted, clutched or faded is so from its first frame', () => {
  const base = { gainDb: 0, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, muted: false, clutched: false, fadedOut: false };
  const open = level(make(), 0.2);
  expect(level(new MusicChannel(SR, DEFAULT_FEEL, { ...base, muted: true }), 0.06)).toBeLessThan(-100);
  expect(level(new MusicChannel(SR, DEFAULT_FEEL, { ...base, clutched: true }), 0.06)).toBeCloseTo(open - 30, 0);
  expect(level(new MusicChannel(SR, DEFAULT_FEEL, { ...base, fadedOut: true }), 0.06)).toBeCloseTo(open - 30, 0);
});
```

In the same file's existing config tests the expected configurations gain `music: null` (the `defaults` object, and `c` in "a well-formed configuration is kept").

```ts
// tests/app/engine.spec.ts
test('an engine replaced after its page process died keeps the EQ, filter, volume and mute', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    for (const id of ['high_up', 'high_up', 'filter_down', 'filter_down', 'filter_down', 'music_down', 'music_down'] as const) { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); }
    await expect.poll(async () => (await h.engineState())?.music.gainDb, { timeout: 5000 }).toBeCloseTo(-4, 5);
    const before = (await h.probe([1000], 0.5)).toneDb[0][0];
    const first = await h.main<number>(`${ENGINE}.id`); expect(await killEngine(h)).toBe(first);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect(await h.main<number>(`${ENGINE}.id`)).not.toBe(first);
    const m = (await h.engineState())!.music;
    expect(m.eqHighDb).toBeCloseTo(3.84, 5); expect(m.filterPos).toBeCloseTo(-3, 5); expect(m.gainDb).toBeCloseTo(-4, 5); expect(m.filterOn).toBe(true); expect(m.muted).toBe(false);
    expect(Math.abs((await h.probe([1000], 0.5)).toneDb[0][0] - before)).toBeLessThan(0.5);
    await expect((await h.windowByPath('/hud/')).getByTestId('eq-high-value')).toHaveText('+3.8');
    await h.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(async () => (await h.engineState())?.music.muted).toBe(true);
    const second = await h.main<number>(`${ENGINE}.id`); await expect.poll(() => killEngine(h, first), { timeout: 10000 }).toBe(second);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect((await h.engineState())!.music.muted).toBe(true);
  } finally { await h.close(); }
});
```

(`killEngine`, `ENGINE` and `wav` are the file's existing helpers.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/config.test.ts tests/unit/dsp/musicChannel.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** the type, `musicSettingsOf`, the parse, the channel's start values, the core/worklet/host plumbing and the wiring in `index.ts`.

- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app` — Expected: all pass.

- [ ] **Step 5: Commit** — `git commit -am "Keep the music settings when the sound engine is started again"`

---

### Task 6: A time limit for Setup's cable switch-off

The owner: "Give Setup's 'switch the cable off' step a time limit of its own." Today Setup and the uninstaller wait on the helper with `ExecWait`, without a limit: a helper stuck in Windows' sound service would hold Setup for ever. Ruling R0.4: every helper call Setup and the uninstaller make gets a limit through `nsExec` (it ends the helper when the limit passes); `audio cable off` has its own, 10 s; the others 30 s.

**Files:**
- Create: `native/helper/src/testhooks.rs`
- Modify: `native/helper/src/main.rs` (`mod testhooks;`), `native/helper/src/win/mod.rs`, `installer/minidj.nsh`, `tests/windows/e2e-machine.ps1`, `.github/workflows/windows.yml`

**Interfaces:**
- Produces (Rust, portable): `pub fn stall_ms(test: Option<&str>, stall: Option<&str>) -> Option<u64>` — `Some(n)` only when `test` is `Some("1")` and `stall` is a whole number from 1 to 600000. `win::run` calls it with `MINIDJ_TEST` and `MINIDJ_TEST_STALL_CABLE_OFF_MS` before `audio cable off`; with `Some(n)` it appends `start <pid>` to the file named by `MINIDJ_TEST_STALL_LOG` (when set), sleeps `n` ms, appends `end <pid>`, then switches the cable off as usual.
- Produces (NSIS): `!define MINIDJ_CABLE_OFF_LIMIT_MS 10000`, `!define MINIDJ_HELPER_LIMIT_MS 30000`. `MiniDJ_Helper OUT ARGS` runs `nsExec::Exec /TIMEOUT=${MINIDJ_HELPER_LIMIT_MS}` and pops the result into `OUT` (the exit code, `error` when it could not start, `timeout` when ended at the limit). A new `MiniDJ_CableOff OUT` does the same for `audio cable off` with `${MINIDJ_CABLE_OFF_LIMIT_MS}`; all three switch-offs (customCheckAppRunning step 1, customInstall step d, customUnInstall step 1) use it. The header comment's "failed" becomes "error" or "timeout". The uninstaller's "could not switch VB-CABLE off" message also covers `error` and `timeout` (it already shows for any value other than `skipped`, 0 and 3).
- Produces (machine script): `Install -StallCableOffMs <ms>`: for that Setup run only, `MINIDJ_TEST=1`, `MINIDJ_TEST_STALL_CABLE_OFF_MS=<ms>` and `MINIDJ_TEST_STALL_LOG=<a new file under $env:TEMP>` are in Setup's environment (set before `Start-Process`, removed after). Checks: Setup's exit code 0; its run took less than `<ms>` (no switch-off waited for the whole stall); the stall log has at least one `start` line and no `end` line, and no `minidj-helper.exe` whose command line has `audio cable off` is still running (every stalled switch-off was ended at its limit, not left behind). It prints the run's length and the log.

- [ ] **Step 1: Write the failing Rust test** in `testhooks.rs`

```rust
#[cfg(test)] mod tests { use super::*;
  #[test] fn the_stall_counts_only_in_a_test_run() {
    assert_eq!(stall_ms(Some("1"), Some("90000")), Some(90000));
    assert_eq!(stall_ms(None, Some("90000")), None); assert_eq!(stall_ms(Some("0"), Some("90000")), None); assert_eq!(stall_ms(Some("true"), Some("90000")), None);
    for bad in ["0", "-5", "600001", "1.5", "x", ""] { assert_eq!(stall_ms(Some("1"), Some(bad)), None, "{bad}"); }
    assert_eq!(stall_ms(Some("1"), None), None); assert_eq!(stall_ms(Some("1"), Some("600000")), Some(600000));
  }
}
```

- [ ] **Step 2: Run** `cd native/helper && cargo test` — Expected: FAIL (module missing). **Implement** `stall_ms` and its use in `win/mod.rs`. **Run** `cargo test && cargo check --target x86_64-pc-windows-msvc` — Expected: PASS.

- [ ] **Step 3: Change `installer/minidj.nsh`** as the Interfaces block says. Keep every other line's behaviour.

- [ ] **Step 4: Add `-StallCableOffMs`** to `tests/windows/e2e-machine.ps1` (param `[int] $StallCableOffMs = 0`, used only by `Install`), and to the workflow, after "Check the state after the upgrade", for the managed legs:

```yaml
      # Setup's cable switch-off has a time limit of its own (10 s): with every switch-off stalled for 120 s,
      # Setup must still finish, well inside the stall, with each stalled switch-off ended at its limit.
      - name: Run Setup again with the cable switch-off stalled
        if: always() && steps.install.outcome != 'skipped' && matrix.cable != 'declined'
        timeout-minutes: 10
        run: pwsh -NoProfile -File tests/windows/e2e-machine.ps1 -Action Install -Upgrade -StallCableOffMs 120000 -Leg $env:MINIDJ_E2E_CABLE -Helper e2e-helper/minidj-helper.exe -Setup $env:MINIDJ_E2E_SETUP -Label 'after the stalled upgrade'
```

- [ ] **Step 5: Verify** `npm run typecheck && npm test` (nothing in `src/` changed) and read the diff of `minidj.nsh` once more against the Interfaces block. The NSIS script is built only on the runner: the `installer` job builds it, and the e2e step above proves the limit.

- [ ] **Step 6: Commit** — `git add native/helper installer tests/windows .github/workflows/windows.yml && git commit -m "Give Setup's cable switch-off a time limit of its own"`

---

### Task 7: Hand-over (done by the controller after the green run)

**Files:** `README.md`, `docs/preview-checklist.md`, `docs/windows-proofs.md`, this plan's amendments.

- [ ] **Step 1:** Push, and get CI (linux, windows) and Windows proofs (proofs, installer, e2e fresh, preinstalled, declined) green on one commit. The first run after Task 1 gives the crash silence "before"; the green run after Task 6 gives "after", the sleep and wake times and the stalled Setup's length.
- [ ] **Step 2:** `docs/windows-proofs.md`: a section "Preview follow-ups" with each run's number, commit and machine image; the silence before and after (the test's `longest silence` lines, both legs), the sleep and wake times, the stalled Setup's length and its stall log.
- [ ] **Step 3:** `README.md`: the compact view's status line and the tray tooltip; `STARTING` also after waking; an engine started again keeps the controls as they were; what sleep does. `docs/preview-checklist.md`: item 15 (the silence after a crash should now be short), item 19 (sleep and wake as now built), new items for the compact status line, the tooltip, hibernate (if the PC can), and "Known limits" without the controls resetting.
- [ ] **Step 4:** This plan's "Amendments made during execution" lists what changed while carrying it out. Commit and push.

## Rulings

- **R0.1 Sleep and the guard.** MiniDJ lets go on Electron's `suspend` and takes hold one second after `resume` once its engine flows; the guard is not stood down, but times out on awake time only (Windows' unbiased interrupt time), so a guard that slept through no beats never acts on the wake. *Cost if wrong:* if Windows sends no `suspend` (some Modern Standby PCs), MiniDJ keeps the cable through the sleep and relies on its usual rules after the wake (an engine that does not flow lets go after 3 s); the guard still does not fire just for having slept.
- **R0.2 Clear on every take-hold.** Not only after a crash: any let-go can leave a remembered route (an app that was closed then, a crash, a power cut), and the cost is one session list plus one call per running routed app, about 0.1 to 0.3 s, before the cable goes on. *Cost if wrong:* a little more time before the cable is on at each take-hold; a per-app output the user set for Spotify in Windows' volume mixer is reset to Default (MiniDJ already does that when it lets go).
- **R0.3 What an engine restart keeps.** Volume, the three EQ bands, the filter position and switch, mute, clutch and the clutch fade. Not kept: which way the bass drop and bass cut toggles go next. *Cost if wrong:* a user who expected a restart to unmute finds it still muted (the HUD says MUTED).
- **R0.4 Setup's limits.** 10 s for `audio cable off`, 30 s for every other helper call, through `nsExec /TIMEOUT` (it ends the helper). *Cost if wrong:* a switch-off that would have finished after 10 s is cut off; the cable then stays on until MiniDJ starts (after an install) or the next sign-in (after an uninstall), as with a helper that fails.
- **R0.5 The compact status line** makes the compact HUD 22 px taller (240×154). *Cost if wrong:* the compact HUD covers a little more of the screen.
- **R0.6 Measuring the silence.** A helper recording in 20 ms windows, the tone "not heard" at or below −45 dB, the silence the longest such run after the new MiniDJ's launch begins. The "before" figure comes from the run on Task 1's commit, the "after" one from the final run: two runs, two machines of the same image. *Cost if wrong:* machine-to-machine variation blurs a small difference; the log line that the route was cleared before the cable went on is checked on the final run either way.

## Amendments made during execution

- **Task 2b (added).** The first runner run after Task 2 (run 46360537019) failed the crash, sleep and remembered-default tests: the routed tone stayed on the speakers. Printing the routed program's sessions (commit 9f5510b, run 46363802946) showed Windows listing an old, inactive session of it on the cable beside the active one on the speakers, and `poll()` counted any session on the cable as routed. Ruling R0.11: `poll()` decides per process from its active sessions; a process with none (paused) keeps the old rule. *Cost if wrong:* an app with a second active stream pinned to another device is routed again every 2 s and named `CHECK OUTPUT` after 6 s, which is the right signal for a stream MiniDJ cannot move.
- **Task 4b (added after Task 4's review).** Ruling R0.7: suspend and resume count the engine as not flowing until its next report, so flow from before the sleep does not count after it. Ruling R0.8: for 30 s after a wake a refused take-hold is tried again every 2 s, and the status stays `STARTING` meanwhile (unless the helper is blocked); a let-go in that time still waits the usual 30 s. Ruling R0.9: while asleep, 30 s of engine flow counts as a wake, so a lost or late wake notice does not leave MiniDJ let go until it is restarted. Ruling R0.10: `HELPER LOST` outranks `STARTING`. *Costs if wrong:* a take-hold after a wake waits for one more engine report; up to 15 extra helper calls after a wake, and a real refusal shown up to 30 s late; a machine that runs on for over 30 s after the sleep notice is taken as awake (the guard counts awake time only, so the usual rules apply after the wake); none.
- **Task 5's tests (strengthened).** Ruling R0.12: the plan's check that a restored engine "sounds as one turned there" ran at 1 kHz, where the EQ and filter it was meant to see change the level by 0.03 dB; the unit test now also compares at 8 kHz, and the app test at 100 Hz, 1 kHz and 8 kHz with a low-EQ cut that makes 100 Hz at least 5 dB quieter than flat. The app test also waits for the main process to drop the killed engine's last state before it polls for the new one (otherwise it read the dead engine's `ok`). Preflight ruling R-pf1 covered all four test files that build a music state (bus, routing, tray, format), not three.
- **Task 6's runner check (tightened).** Run 46374102619 showed four stalled switch-offs in each managed leg and Setup taking 52.5 s and 47.6 s; the check now requires exactly four and Setup under four limits plus 30 s. R0.4's cost is worded for an upgrade: after an ordinary uninstall the sign-in check is gone too, so a switch-off cut off at its limit leaves the cable on until the user acts (the uninstaller's message says how), as a failing helper does. The first upgrade from the first preview still runs that preview's uninstaller, whose switch-offs have no limit.
- **The final review's fix wave.** Ruling R0.13: the runner's "heard" times no longer include the 4 s pause the diagnostics added; the session listings come after the tone is heard (or before the failure). Ruling R0.14: R0.9's 30 s counts only engine reports that kept coming (a gap of over 2 s restarts it), so an ordinary wake, with the clock counting through the sleep, is not logged as "taken as awake". Ruling R0.15: the wave also took the review's small fixes (a quick-retry take-hold told as the wake, an upgraded compact HUD kept on screen, Setup no longer asking a helper that timed out 29 more times, a missing level not counted as heard, a hold-rate check and two app tests made to wait on conditions instead of fixed pauses).
- **During the fix wave.** Ruling R0.16: a saved HUD position is kept where at least 40 px of it show, as before, and is then moved wholly onto that display (so a compact HUD that grew 22 px and was saved at the bottom edge shows its new status line). *Cost if wrong:* a HUD the user had pushed partly off a screen edge comes back wholly on screen at the next start.
- **Task R1 (added after run 46384350668).** The crash test's last check failed once: after a minute through MiniDJ, the tone it played sat a fraction of a hertz off 440 Hz, because MiniDJ's drift correction follows the cable's clock, and a 2 s measurement at exactly 440 Hz missed it while the overall level was the tone's. Ruling R0.17: the runner's checks that MiniDJ itself plays the tone on Scream (six unmute checks) use the overall level, above -30 dB; the muted checks and every check of the tone played straight on Scream keep the 440 Hz level. *Cost if wrong:* those six checks would also pass for any sound MiniDJ played at that level (the muted check before each still shows the tone went only through MiniDJ).
