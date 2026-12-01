# MiniDJ Controls and Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner's three points from the preview: holding a key turns three times faster (two seconds from the centre to an end), new keys reset everything (`/`) and make big moves (a held `*` layer, with an EQ kill, an EQ reset, the filter to centre and the bass drop), and the HUD and the key guide get a look of their own (a hardware mixer: graphite, ivory, vermilion LED ladders, Bahnschrift) while keeping their structure.

**Architecture:** Holds change two defaults (`DEFAULT_FEEL`), and a settings file written by the preview moves to them (settings version 2). The new actions live in the existing `MusicChannel`, each eased through the existing glides. Keys gain a small layer module shared by the press tracker and the key table: Enter and `*` become two layer keys under one rule, the `*` layer reads a new `musicStarKeys` table, and the Rust hook keeps every keypad key under a held `*` from other apps, as it does under Enter (a new modifier bit, 32). The look is a set of CSS custom properties, two pure functions that say how many LED segments light, and segment elements in place of the bars, at the same positions and with the same test ids.

**Tech Stack:** As before: Electron 45.5.0, TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0, Rust helper. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`, section 5 ("Music mode", "How controls feel", "Rules for keys in both modes", "The HUD window"), 7 ("Keyboard"), 9 and 13. The owner's feedback of 2026-11-30 on the preview, verbatim: "the keybinds are limited (no reset, no big movers)", "holding moves it too slowly", "design is essentially the same as the other repo... don't just follow it — general structure is good though". Where it contradicts the spec, the feedback wins and the Rulings say how (R-c1 replaces "about six seconds"; R-c4 replaces "the look carries over from the current HUD"). Earlier plans: `2026-11-27-minidj-core.md`, `2026-11-27-minidj-windows.md`, `2026-11-30-minidj-preview-follow-ups.md` (their amendments hold). The tape plan, `2026-11-30-minidj-tape-loops-effects.md`, is paused after its Task 1 and resumes after this plan (R-c5); Task 3 says how its Enter layer reuses this one.

## Global Constraints

- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy.
- Test hooks only in test mode (`MINIDJ_TEST=1`), in the app and in the helper.
- App tests launch through `tests/support/launch.ts`, never rely on less than about 2 s of timing margin, and close the app in `finally`.
- No allocation on the audio thread in steady state: no `new`, array or object literals inside `process()` paths. The new actions run once per key press and keep what they remember in number fields.
- Nothing clicks: every value moves through its glide (a tap takes `tapSeconds`, 0.06 s by default), every switch with its own fade.
- Holds are steady and never speed up. Defaults: a hold starts **0.25 s** after the press and takes **2 s** from the centre to an end: EQ **6 dB/s**, filter **6 positions/s**, volume **18 dB/s**. The settings clamps stay (tap 0.01–0.5 s, hold delay 0.1–2 s, centre to end 1–30 s).
- Keys (Num Lock off): `/` is **Reset all**. `*` held, then a key: `8`/`9` high −6/+6 dB, `5`/`6` mid −6/+6, `2`/`3` low −6/+6, `0`/`.` filter −4/+4 positions, `1`/`4` volume −6/+6 dB, `7` EQ kill (again: back), `-` EQ reset, `+` bass drop, `Enter` filter to centre, `/` nothing. `*` alone does nothing. While armed, MiniDJ keeps from other apps only keys it has assignments for, and every keypad key pressed while a captured layer key (Enter or `*`) is down.
- The look's tokens are exactly those in Task 5. Window sizes stay: HUD large 366 × 306, compact 240 × 154, guide 366 × 318. Every existing `data-testid` stays.
- Documents for the owner and friends are in plain words. Runner results go in `docs/windows-proofs.md` with their run numbers.
- The repository is public: never commit the VB-CABLE package, the cloudflared program or `.superpowers/`.
- No pull request, no public release. Commit after every task with the attribution lines from the session instructions. Never mention a model name in code, comments, docs or test names.
- Everything in `src/` must still run and pass on Linux with the helper absent or faked; nothing may import a Windows-only module at load time.

## Review Focus

1. **The owner's own settings file from the preview.** The preview writes every field whenever any setting changes (a drag of the HUD is enough), so the owner's `settings.json` says `version: 1`, holds of 0.35 s and 6 s, and `/` unassigned. Expected: after the update the holds are the new ones and `/` resets, and everything the owner chose (position, view, opacity, any other key) is kept. Pinned in Task 1 (the holds) and Task 3 (`/`).
2. **`*` let go before the key pressed under it.** Expected: that key's release still reaches its own `*`-layer action, `*`'s own release does nothing, and a release-all (Num Lock on, the keypad switched off) lifts a held layer action. Pinned in Task 3.
3. **Typing under a held `*` with a game in front**, including keys that have nothing on the `*` layer, and Num Lock coming on or the keypad switch going off while `*` is down. Expected: none of those keys reaches the game while armed; the layer ends when the keypad stops being armed. Pinned in Task 4 (the hook's tests and the runner check).
4. **A big move, the EQ kill or a reset pressed while a plain key is still held** (a hold turning). Expected: the hold stops, the value lands exactly where the press says, and the plain key's later release changes nothing. Pinned in Task 2.
5. **Reset all from the far ends**: volume at −60 dB, the bands at ±12, the filter at an end and off, muted, clutched and faded. Expected: one press brings everything home without a click, and the channel then sounds like a fresh one. Pinned in Task 2.

## File Structure

```
src/shared/actions.ts            DEFAULT_FEEL 0.25 s / 2 s (Task 1); the 14 new action ids and labels (Task 2)
src/shared/settings.ts           version 2 and the preview's migration (Tasks 1, 3); musicStarKeys, STAR_LAYER_KEYS, `/` (Task 3)
src/shared/music.ts              BIG_EQ_STEP_DB, BIG_FILTER_STEP, BIG_GAIN_STEP_DB (Task 2)
src/dsp/musicChannel.ts          the big moves, eq_kill, eq_reset, filter_center, reset_all (Task 2)
src/keys/keyIds.ts               MOD_STAR (Task 3)
src/keys/layers.ts               KeyLayer, KEY_LAYERS, layerInUse: the layer keys, for the tracker and the table (Task 3)
src/keys/pressTracker.ts         layer keys under one rule: Enter's tap, the * layer (Task 3)
src/keys/table.ts                a layer key is captured while it is in use (Task 3)
src/main/windows/guideWindow.ts  guideKeys with the * layer; STAR_KEY_LABEL (Task 3)
src/renderer/guide/main.tsx      the second line and the legend (Task 3); the look (Task 5)
native/helper/src/decider.rs     MOD_STAR: no key under a held * reaches another app (Task 4)
src/renderer/hud/hud.css         the guide's key cell (Task 3); the tokens and the whole look (Task 5)
src/renderer/hud/Hud.tsx         LED ladders, the segmented meter, the header band, the status light (Task 5)
src/renderer/hud/format.ts       STATUS_COLOUR (moved here), BADGE_COLOUR, the segment counts and functions (Task 5)
scripts/make-icon.mjs, resources/icon.png, resources/icon.ico   the icon in the new palette (Task 5)
README.md, docs/preview-checklist.md, docs/windows-proofs.md    (Task 6)
```

---

### Task 1: Faster holds

The owner: "holding moves it too slowly". Ruling R-c1: 2 s from the centre to an end, after 0.25 s, still steady. Ruling R-c10: a file the preview wrote moves to the new timings.

**Files:**
- Modify: `src/shared/actions.ts:30`, `src/shared/settings.ts`
- Test: `tests/unit/dsp/musicChannel.test.ts`, `tests/unit/shared/settings.test.ts`, `tests/unit/main/settingsStore.test.ts`, `tests/app/keys.spec.ts`, `tests/app/globalKeys.spec.ts`

**Interfaces:**
- Produces: `DEFAULT_FEEL = { tapSeconds: 0.06, holdDelaySeconds: 0.25, holdSecondsCentreToEnd: 2 }`; `DEFAULT_SETTINGS.feel` copies it. `MusicChannel` keeps its rate formulas (`MUSIC_EQ_LIMIT_DB / span`, `FILTER_POS_LIMIT / span`, `36 / span`).
- Produces: `Settings.version: 2` (the type and `DEFAULT_SETTINGS`); `sanitizeSettings` always returns version 2. A `raw` whose `version` is not 2 was written in full by an earlier MiniDJ with that version's defaults, so its `feel.holdDelaySeconds` of exactly `0.35` becomes `0.25`, and its `feel.holdSecondsCentreToEnd` of exactly `6` becomes `2`; any other value is kept and clamped as now. Task 3 adds `/` to the same migration.

- [ ] **Step 1: Write the failing unit tests**

In `tests/unit/dsp/musicChannel.test.ts`, replace the test "holding an EQ key turns 2 dB per second after the delay" with these two (the file's own `make`, `run` helpers):

```ts
test('holding keys turns 6 dB per second on the EQ, 6 positions per second on the filter and 18 dB per second on the volume', () => {
  const ch = make();
  for (const id of ['mid_up', 'filter_down', 'music_down'] as const) ch.handle({ id, phase: 'down' });
  run(ch, 0.25 + 1);
  for (const id of ['mid_up', 'filter_down', 'music_down'] as const) ch.handle({ id, phase: 'up' });
  const s = ch.state();
  expect(s.eqMidDb).toBeGreaterThan(1.92 + 5.7); expect(s.eqMidDb).toBeLessThan(1.92 + 6.3);
  expect(s.filterPos).toBeLessThan(-1 - 5.7); expect(s.filterPos).toBeGreaterThan(-1 - 6.3);
  expect(s.gainDb).toBeLessThan(-2 - 17.1); expect(s.gainDb).toBeGreaterThan(-2 - 18.9);
  run(ch, 1); expect(ch.state().eqMidDb).toBeCloseTo(s.eqMidDb, 3); expect(ch.state().filterPos).toBeCloseTo(s.filterPos, 3); expect(ch.state().gainDb).toBeCloseTo(s.gainDb, 3);
});
test('a hold starts a quarter of a second after the press', () => {
  const ch = make(); ch.handle({ id: 'high_up', phase: 'down' });
  run(ch, 0.24); expect(ch.state().eqHighDb).toBeCloseTo(1.92, 6);
  run(ch, 0.11); expect(ch.state().eqHighDb).toBeCloseTo(1.92 + 0.1 * 6, 2);
  ch.handle({ id: 'high_up', phase: 'up' });
});
```

In `tests/unit/shared/settings.test.ts` (add `import { DEFAULT_FEEL } from '../../../src/shared/actions';`):

```ts
test('holds start after a quarter of a second and take two seconds from the centre to an end', () => {
  expect(DEFAULT_FEEL).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.25, holdSecondsCentreToEnd: 2 });
  expect(DEFAULT_SETTINGS.feel).toEqual(DEFAULT_FEEL); expect(DEFAULT_SETTINGS.version).toBe(2);
});
test('a file from the preview (version 1) takes the new hold timings, and keeps timings that were changed', () => {
  const preview = { version: 1, feel: { tapSeconds: 0.06, holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 } };
  expect(sanitizeSettings(preview)).toMatchObject({ version: 2, feel: { tapSeconds: 0.06, holdDelaySeconds: 0.25, holdSecondsCentreToEnd: 2 } });
  expect(sanitizeSettings({ version: 1, feel: { holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 9 } }).feel).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 9 });
  // Saved by this version, the old timings are a choice and stay.
  expect(sanitizeSettings({ version: 2, feel: { holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 } }).feel).toEqual({ tapSeconds: 0.06, holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 });
  expect(sanitizeSettings(sanitizeSettings(preview))).toEqual(sanitizeSettings(preview));
});
```

and change two existing expectations there: in "valid fields survive and invalid ones are replaced one by one", `holdSecondsCentreToEnd: 6` → `2`; in "the result shares nothing with the defaults…", `sanitizeSettings({ version: 7 }).version).toBe(1)` → `toBe(2)`. In `tests/unit/main/settingsStore.test.ts`, "an old file with missing and out-of-range values still loads": `expect(s.version).toBe(1)` → `toBe(2)`.

(Checked against a scratch build: the three holds land at +7.92 dB, −7 positions and −20 dB, and the value at 0.35 s is 2.52 dB. Of the existing unit tests, the new defaults break only the replaced one and "valid fields survive…"; the version breaks the two version expectations named below.)

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/dsp/musicChannel.test.ts tests/unit/shared/settings.test.ts tests/unit/main/settingsStore.test.ts`
Expected: FAIL — the mid band is at about +3.7 dB after 1.25 s, the value at 0.35 s is still 1.92, the defaults and the version are the old ones.

- [ ] **Step 3: Change the app tests that pin the old pace**

In `tests/app/keys.spec.ts`, the first test becomes the one below up to its rate check (the rest of it, from "The release reaches the engine…", stays):

```ts
test('a tap is one step and a hold turns steadily until release', async () => {
  const h = await launchApp();
  try {
    const hud = await h.windowByPath('/hud/'); await hud.bringToFront(); await hud.getByTestId('hud-root').click();
    await hud.keyboard.press('Numpad9'); await expect.poll(() => high(h)).toBeCloseTo(1.92, 1);
    // From the bottom of the band, so that the hold has 22 dB to turn through before it could reach the top.
    for (let i = 0; i < 8; i++) { await h.dispatch({ id: 'high_down', phase: 'down' }); await h.dispatch({ id: 'high_down', phase: 'up' }); }
    await expect.poll(() => high(h)).toBe(-12);
    // The hold turns 6 dB a second: its rate is measured between two readings 1.5 s apart, once it turns (past the press's own step).
    await hud.keyboard.down('Numpad9'); await expect.poll(() => high(h), { intervals: [20] }).toBeGreaterThan(-12 + 1.92 + 0.2);
    const from = await high(h); const fromAt = Date.now();
    await new Promise((r) => setTimeout(r, 1500));
    const to = await high(h); const toAt = Date.now(); await hud.keyboard.up('Numpad9');
    const rate = (to - from) / ((toAt - fromAt) / 1000); expect(rate).toBeGreaterThan(4.2); expect(rate).toBeLessThan(7.8);
```

(±30 % around 6, as 1.4–2.6 was around 2.) "losing focus while holding stops the turn" becomes:

```ts
test('losing focus while holding stops the turn', async () => {
  const h = await launchApp();
  try {
    const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click();
    // From the bottom of the band: a turn that went on would need over 3 s to reach the top, so it cannot hide there.
    for (let i = 0; i < 7; i++) { await h.dispatch({ id: 'high_down', phase: 'down' }); await h.dispatch({ id: 'high_down', phase: 'up' }); }
    await expect.poll(() => high(h)).toBe(-12);
    await hud.keyboard.down('Numpad9'); await new Promise((r) => setTimeout(r, 900));
    await hud.evaluate(() => window.dispatchEvent(new Event('blur'))); await new Promise((r) => setTimeout(r, 300));
    const v = await high(h); await new Promise((r) => setTimeout(r, 1000)); expect(await high(h)).toBeCloseTo(v, 1);
  } finally { await h.close(); }
});
```

In `tests/app/globalKeys.spec.ts`, `holdNine` starts from the bottom too, so that the let-go tests keep more than 3 s of margin at 6 dB/s:

```ts
/**
 * Takes the high band to its bottom, then holds keypad 9 through the hook until the band is turning
 * (past the one step of a tap). A turn that nobody let go of would then need over 3 s to reach the top.
 */
async function holdNine(h: AppHandle, f: ReturnType<typeof fakeHelper>): Promise<void> {
  for (let i = 0; i < 7; i++) { await h.dispatch({ id: 'high_down', phase: 'down' }); await h.dispatch({ id: 'high_down', phase: 'up' }); }
  await expect.poll(() => high(h), LONG).toBe(-MUSIC_EQ_LIMIT_DB);
  f.send('{"k":"kp:9","m":0,"d":true}');
  await expect.poll(() => high(h), { ...LONG, intervals: [50] }).toBeGreaterThan(-MUSIC_EQ_LIMIT_DB + 1.92 + 0.3);
}
```

- [ ] **Step 4: Run the hold-rate app test to see it fail**

Run: `npm run build && xvfb-run -a npx playwright test tests/app/keys.spec.ts`
Expected: "a tap is one step and a hold turns steadily until release" FAILS with a rate near 2, below 4.2.

- [ ] **Step 5: Implement** the new `DEFAULT_FEEL` and settings version 2 with the hold-timing migration, as the Interfaces block says.

- [ ] **Step 6: Run everything this task touches**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/keys.spec.ts tests/app/globalKeys.spec.ts`
Expected: all pass (the hold measures about 6 dB/s).

- [ ] **Step 7: Commit** — `git add src/shared tests/unit/dsp/musicChannel.test.ts tests/unit/shared/settings.test.ts tests/unit/main/settingsStore.test.ts tests/app/keys.spec.ts tests/app/globalKeys.spec.ts && git commit -m "Hold faster: a quarter of a second before the turn, two seconds from the centre to an end"`

---

### Task 2: Reset all, big moves, EQ kill, EQ reset and filter to centre in the music channel

The owner: "the keybinds are limited (no reset, no big movers)". This task makes the sounds; Task 3 puts them on keys. Rulings R-c2, R-c3, R-c6, R-c7.

**Files:**
- Modify: `src/shared/actions.ts`, `src/shared/music.ts`, `src/dsp/musicChannel.ts`
- Create: `tests/unit/shared/actions.test.ts`
- Test: `tests/unit/dsp/musicChannel.test.ts`

**Interfaces:**
- Produces: `MUSIC_ACTIONS` gains, in this order after `bass_reset`: `high_down_big`, `high_up_big`, `mid_down_big`, `mid_up_big`, `low_down_big`, `low_up_big`, `filter_down_big`, `filter_up_big`, `music_down_big`, `music_up_big`, `eq_kill`, `eq_reset`, `filter_center`, `reset_all`, with the labels in the test below (R-c13). `parseActionEvent` and the engine take them with no further change.
- Produces: in `src/shared/music.ts`, `BIG_EQ_STEP_DB = 6`, `BIG_FILTER_STEP = 4`, `BIG_GAIN_STEP_DB = 6`.
- Produces, in `MusicChannel.handle` (each acts on `down`; its `up` does nothing):
  - `<band>_down_big` / `<band>_up_big`: ends any hold on that band, then moves the band's target by ∓/± `BIG_EQ_STEP_DB` from where it is heading (`Glide.target`), eased over `tapSeconds`, clamped to ±12. `music_down_big` / `music_up_big`: the same on the volume, ±6 dB, clamped to −60…+12.
  - `filter_down_big` / `filter_up_big`: the same on the dial, ±4 positions, clamped to ±12; a move from off the centre that would reach or cross the centre stops on it (the plain filter keys' rule).
  - `eq_kill`: ends the three bands' holds. First press: remembers the three targets and moves all three to −12. Next press: moves them back to what was remembered. `eq_reset`, `reset_all` and `music_normalize` forget it (the next press kills again).
  - `eq_reset`: ends the three bands' holds, moves them to 0, restarts the bass drop and bass cut alternations (as `bass_reset` does), forgets a kill.
  - `filter_center`: ends the dial's hold and moves it to 0; the on/off switch stays.
  - `reset_all`: everything `eq_reset` does; the dial to 0 and the volume to 0 dB (holds ended, `tapSeconds`); the filter switched on (`FILTER_SWITCH_SECONDS`) if it was off; unmuted (`MUTE_FADE_SECONDS`), clutch released (`CLUTCH_UP_SECONDS`) and the clutch fade up (0.4 s) where they were down.
  - No new `MusicState` field; `MusicSettings` is unchanged. The kill's memory is three number fields: nothing is allocated per press.
- Consumes: `Glide.target`, `Glide.moveTo`, `StepControl.cancel` (existing).

- [ ] **Step 1: Write the failing tests**

`tests/unit/shared/actions.test.ts`:

```ts
import { expect, test } from 'vitest';
import { ACTION_LABELS, MUSIC_ACTIONS } from '../../../src/shared/actions';
test('the new actions follow the old ones, each with its label', () => {
  expect(MUSIC_ACTIONS.indexOf('bass_reset')).toBe(19);
  expect(MUSIC_ACTIONS.slice(20, 34).map((id) => [id, ACTION_LABELS[id]])).toEqual([
    ['high_down_big', 'Highs −6 dB'], ['high_up_big', 'Highs +6 dB'], ['mid_down_big', 'Mids −6 dB'], ['mid_up_big', 'Mids +6 dB'],
    ['low_down_big', 'Bass −6 dB'], ['low_up_big', 'Bass +6 dB'], ['filter_down_big', 'Filter 4 darker'], ['filter_up_big', 'Filter 4 brighter'],
    ['music_down_big', 'Music −6 dB'], ['music_up_big', 'Music +6 dB'], ['eq_kill', 'EQ kill toggle'], ['eq_reset', 'EQ reset'],
    ['filter_center', 'Filter to centre'], ['reset_all', 'Reset all'],
  ]);
});
```

(The minus signs are U+2212, as in the existing labels.) In `tests/unit/dsp/musicChannel.test.ts` (its own `SR`, `make`, `run`, `tap`, `level` helpers and `sine`, `maxDelta`):

```ts
const home = { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, gainDb: 0, muted: false, clutched: false, fadedOut: false };
test('big moves: 6 dB on each EQ band and the volume, 4 positions on the filter, and they stop at the ends', () => {
  const ch = make();
  tap(ch, 'high_up_big'); expect(ch.state().eqHighDb).toBeCloseTo(6, 6); tap(ch, 'high_up_big', 2); expect(ch.state().eqHighDb).toBe(12);
  tap(ch, 'mid_down_big'); expect(ch.state().eqMidDb).toBeCloseTo(-6, 6); tap(ch, 'mid_down_big', 2); expect(ch.state().eqMidDb).toBe(-12);
  tap(ch, 'low_up_big'); tap(ch, 'low_down_big', 2); expect(ch.state().eqLowDb).toBeCloseTo(-6, 6);
  tap(ch, 'music_down_big'); expect(ch.state().gainDb).toBeCloseTo(-6, 6); tap(ch, 'music_up_big', 4); expect(ch.state().gainDb).toBe(12);
  tap(ch, 'music_down_big', 13); expect(ch.state().gainDb).toBe(-60);
  tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBeCloseTo(-4, 6); tap(ch, 'filter_down_big', 3); expect(ch.state().filterPos).toBe(-12);
  tap(ch, 'filter_up_big'); expect(ch.state().filterPos).toBeCloseTo(-8, 6);
});
test('a big move goes on from where a tap is heading, and holding its key moves it once', () => {
  const ch = make(); ch.handle({ id: 'high_up', phase: 'down' }); ch.handle({ id: 'high_up', phase: 'up' }); ch.handle({ id: 'high_up_big', phase: 'down' }); run(ch, 2);
  expect(ch.state().eqHighDb).toBeCloseTo(7.92, 6); ch.handle({ id: 'high_up_big', phase: 'up' }); run(ch, 1); expect(ch.state().eqHighDb).toBeCloseTo(7.92, 6);
});
test('a big filter move that reaches or crosses the centre stops on it, and the next one moves on', () => {
  const ch = make(); tap(ch, 'filter_down', 2); tap(ch, 'filter_up_big'); expect(ch.state().filterPos).toBe(0);
  tap(ch, 'filter_up_big'); expect(ch.state().filterPos).toBeCloseTo(4, 6); tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBe(0);
  tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBeCloseTo(-4, 6);
});
test('the EQ kill takes every band to -12, and the second press brings back what they were', () => {
  const ch = make(); tap(ch, 'high_up'); tap(ch, 'mid_down', 2); tap(ch, 'low_up_big');
  tap(ch, 'eq_kill'); let s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb]).toEqual([-12, -12, -12]);
  tap(ch, 'high_up'); // a band moved while killed comes back to where it was before the kill too
  tap(ch, 'eq_kill'); s = ch.state(); expect(s.eqLowDb).toBeCloseTo(6, 6); expect(s.eqMidDb).toBeCloseTo(-3.84, 6); expect(s.eqHighDb).toBeCloseTo(1.92, 6);
});
test('EQ reset, reset all and normalize end a kill', () => {
  for (const id of ['eq_reset', 'reset_all', 'music_normalize'] as const) {
    const ch = make(); tap(ch, 'high_up_big'); tap(ch, 'eq_kill'); tap(ch, id); let s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb], id).toEqual([0, 0, 0]);
    tap(ch, 'eq_kill'); s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb], id).toEqual([-12, -12, -12]);
  }
});
test('EQ reset brings the three bands to zero, restarts the bass alternations, and leaves the rest', () => {
  const ch = make(); tap(ch, 'high_up', 2); tap(ch, 'mid_down'); tap(ch, 'music_bass_drop'); tap(ch, 'music_down'); tap(ch, 'filter_down');
  tap(ch, 'eq_reset'); const s = ch.state(); expect([s.eqLowDb, s.eqMidDb, s.eqHighDb]).toEqual([0, 0, 0]); expect(s.gainDb).toBeCloseTo(-2, 6); expect(s.filterPos).toBeCloseTo(-1, 6);
  tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(-12);
});
test('filter to centre centres the dial and leaves the switch as it was', () => {
  const ch = make(); tap(ch, 'filter_up', 5); tap(ch, 'filter_toggle'); tap(ch, 'filter_center'); expect(ch.state()).toMatchObject({ filterPos: 0, filterOn: false });
  tap(ch, 'filter_toggle'); tap(ch, 'filter_down_big'); tap(ch, 'filter_center'); expect(ch.state()).toMatchObject({ filterPos: 0, filterOn: true });
});
test('reset all brings every control home in one press, and the channel sounds as a fresh one', () => {
  const ch = make(); tap(ch, 'high_up', 2); tap(ch, 'mid_down_big'); tap(ch, 'low_up_big'); tap(ch, 'filter_down_big'); tap(ch, 'filter_toggle'); tap(ch, 'music_down_big'); tap(ch, 'music_mute'); tap(ch, 'clutch'); tap(ch, 'music_clutch_fade');
  ch.handle({ id: 'reset_all', phase: 'down' }); ch.handle({ id: 'reset_all', phase: 'up' }); run(ch, 0.5);
  expect(ch.state()).toMatchObject(home);
  for (const hz of [100, 1000, 8000]) expect(Math.abs(level(ch, 0.5, hz) - level(make(), 0.5, hz))).toBeLessThan(0.05);
});
test("a big move, the kill or a reset during a hold ends the hold, and the held key's release changes nothing", () => { // Review Focus 4
  for (const [id, high] of [['high_up_big', 3.42 + 6], ['eq_kill', -12], ['eq_reset', 0], ['reset_all', 0]] as const) {
    const ch = make(); ch.handle({ id: 'high_up', phase: 'down' }); run(ch, 0.5); // 1.92, then 0.25 s of hold at 6 dB/s
    ch.handle({ id, phase: 'down' }); ch.handle({ id, phase: 'up' }); run(ch, 0.5); expect(ch.state().eqHighDb, id).toBeCloseTo(high, 6); // a hold left turning would read 6.42
    ch.handle({ id: 'high_up', phase: 'up' }); run(ch, 1); expect(ch.state().eqHighDb, id).toBeCloseTo(high, 6);
  }
});
test('the new actions put no discontinuity in the sound', () => {
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);
  const actions: MusicActionId[] = ['high_up_big', 'mid_down_big', 'low_up_big', 'filter_down_big', 'music_down_big', 'eq_kill', 'eq_kill', 'filter_up_big', 'music_up_big', 'eq_reset', 'filter_center', 'music_mute', 'clutch', 'music_clutch_fade', 'reset_all'];
  for (let phase = 0; phase < 16; phase++) {
    const ch = make(); const n = SR * 4; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice(); let a = 0;
    for (let i = 0; i < n; i += 128) { if (i % 9600 === 4864 && a < actions.length) ch.handle({ id: actions[a++]!, phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
    expect(ch.state()).toMatchObject(home);
  }
});
test('reset all from the far ends puts no discontinuity in the sound', () => { // Review Focus 5
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);
  for (let phase = 0; phase < 16; phase++) {
    const ch = make();
    tap(ch, 'music_down_big', 10); tap(ch, 'high_up_big', 2); tap(ch, 'mid_down_big', 2); tap(ch, 'low_down_big', 2); tap(ch, 'filter_up_big', 3); tap(ch, 'filter_toggle'); tap(ch, 'music_mute'); tap(ch, 'clutch'); tap(ch, 'music_clutch_fade');
    const n = SR; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice();
    for (let i = 0; i < n; i += 128) { if (i === 4864) ch.handle({ id: 'reset_all', phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
    expect(ch.state()).toMatchObject(home);
  }
});
```

In the same file, "mashing keys keeps every value finite and in range" takes the 14 new ids into its `ids` list as well.

(Checked against a scratch build of these rules: the worst click ratios of the two click tests are 1.007 and 0.998 against the 1.08 bound, and the reset matches a fresh channel to 0.000 dB at 100 Hz, 1 kHz and 8 kHz.)

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/shared/actions.test.ts tests/unit/dsp/musicChannel.test.ts` and `npm run typecheck`
Expected: FAIL — unknown ids do nothing, so every value test and the `home` checks fail (the mute, clutch and fade stay down); the typecheck rejects the new ids.

- [ ] **Step 3: Implement** the ids, labels and constants, and the actions in `MusicChannel` as the Interfaces block says (`music_normalize` also forgets a kill).

- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: all pass.

- [ ] **Step 5: Commit** — `git add src/shared src/dsp/musicChannel.ts tests/unit/shared/actions.test.ts tests/unit/dsp/musicChannel.test.ts && git commit -m "Add reset all, big moves, the EQ kill, EQ reset and filter to centre to the music channel"`

---

### Task 3: The `*` layer, `/` for Reset all, and the guide's second line

Rulings R-c2, R-c3, R-c8, R-c10, R-c11. The HUD's right-click menu lists no keys (only "Show keybinds"), so it does not change; neither does the tray.

**Files:**
- Create: `src/keys/layers.ts`
- Modify: `src/shared/settings.ts`, `src/keys/keyIds.ts`, `src/keys/pressTracker.ts`, `src/keys/table.ts`, `src/main/windows/guideWindow.ts`, `src/renderer/guide/main.tsx`, `src/renderer/hud/hud.css`
- Test: `tests/unit/shared/settings.test.ts`, `tests/unit/keys/pressTracker.test.ts`, `tests/unit/keys/table.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/app/hud.spec.ts`, `tests/app/keys.spec.ts`, `tests/app/globalKeys.spec.ts`

**Interfaces:**
- Produces (settings): `export type StarLayerKey = Exclude<KeypadKey, '*'>`; `export const STAR_LAYER_KEYS: readonly StarLayerKey[]` (`KEYPAD_KEYS` without `*`, same order); `Settings.musicStarKeys: Record<StarLayerKey, MusicActionId | 'none'>`, defaults `'8': 'high_down_big', '9': 'high_up_big', '5': 'mid_down_big', '6': 'mid_up_big', '2': 'low_down_big', '3': 'low_up_big', '0': 'filter_down_big', '.': 'filter_up_big', '1': 'music_down_big', '4': 'music_up_big', '7': 'eq_kill', '-': 'eq_reset', '+': 'music_bass_drop', 'enter': 'filter_center', '/': 'none'`, sanitised key by key like `musicKeys` (an unknown action is `none`, a missing key its default, other keys dropped). `DEFAULT_SETTINGS.musicKeys['/']` = `'reset_all'`; `*` stays `none`. The version-1 migration (Task 1) also turns a `/` that is `none` into `reset_all`.
- Produces (`src/keys/keyIds.ts`): `MOD_STAR = 32`, the bit the hook sets on keys pressed under a held `*` (Task 4).
- Produces (`src/keys/layers.ts`): `export type LayerRules = Pick<Settings, 'musicKeys' | 'musicStarKeys'>`; `export type LayerTable = Readonly<Partial<Record<KeypadKey, MusicActionId | 'none'>>>`; `export interface KeyLayer { key: KeypadKey; bit: number; table(s: LayerRules): LayerTable }`; `export const KEY_LAYERS: readonly KeyLayer[]` = Enter first (`bit: MOD_ENTER`, a frozen empty table: its layer has no assignments yet), then `*` (`bit: MOD_STAR`, `table: (s) => s.musicStarKeys`); `export function layerInUse(layer: KeyLayer, s: LayerRules): boolean` — the layer key's own action is assigned, or any key of its table is.
- Produces (`PressTracker`, rules `Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'macroKeys'>`):
  1. A layer key in use emits nothing when pressed. On release it emits its own action's `down` then `up` if that action is assigned, no other keypad key was pressed while it was down, and it was down for under `ENTER_TAP_MAX_MS` (500 ms; give it a comment saying it serves both layer keys). A layer key not in use is an ordinary key.
  2. A key pressed while a layer key in use is down (the first one held), or, with none held here, a key carrying a layer's bit (Enter's checked first), belongs to that layer. It spoils the held layer keys' taps. With the modifiers a plain key accepts (none, or exactly Ctrl with macro keys on; the layer bits do not count as modifiers), its layer action emits `down` now and `up` at its own release, whatever happened to the layer key meanwhile; `none`, or other modifiers, is silent. It never starts a layer itself: Enter pressed under `*` is the `*` layer's Enter, and `*` pressed under Enter is silent.
  3. Everything else as now: repeats, pairing by key, `releaseAll`.
- Produces: `buildKeyTable(s: Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'macroKeys'>)` captures a key when its own action is assigned or it is a layer key in use; plain entries in keypad order, then the Ctrl entries with macro keys, as now. With the defaults that is all 16 keys.
- Produces: `guideKeys(s)` returns the 16 keys in `KEYPAD_KEYS` order, then 15 entries `{ key: '*+<k>', label }` in `STAR_LAYER_KEYS` order (`No assignment` for `none`). The `*` entry's label is `STAR_KEY_LABEL = 'Hold for the second line'` (exported from `guideWindow.ts`) when `*` has no action of its own and its layer is in use; otherwise its action's label. `GUIDE_SIZE` stays 366 × 318.
- Produces (guide page): each key's cell holds the key name, its label, and, for every key but `*`, a second line `<span class="key-layer" data-testid="guide-star-<k>">` with its `*+<k>` label (empty for `No assignment`). A cell is drawn as unassigned only when both lines are `No assignment`. The header holds `<span class="guide-legend" data-testid="guide-legend">Second line: hold *</span>` between the badge and the close button, shown while any `*+<k>` label is assigned. The cell, measured to fit two-line labels at 366 × 318 (R-c11): `.key` block layout, padding `4px 6px`; `.key-name` floated left, `12px/12px`, weight 700, `margin-right: 5px`; `.key-label` block, `10px/12px`; `.key-layer` block, `clear: both`, `margin-top: 1px`, `9px/11px`, `var(--muted)`; `.guide-legend` 10 px, `var(--muted)`, `margin-left: auto; margin-right: 8px`.
- **For the tape plan's Task 7 (the Enter layer):** it adds `musicEnterKeys` to `Settings` and to `LayerRules`, and gives Enter's entry in `KEY_LAYERS` the table `(s) => s.musicEnterKeys` in place of the empty one. The tracker and the table need nothing more: Enter is then captured whenever its layer has an assignment (`layerInUse`), and keys under Enter use its table, as its Interfaces ask. Its tests start from this plan's versions of `pressTracker.test.ts` and `table.test.ts` (their rule literals carry `musicStarKeys`; `/` is no longer an unassigned plain key, so a test that needs one clears it, as "repeats and unassigned keys emit nothing" does below). Its `enter+<k>` guide entries become the guide's third line (`data-testid="guide-enter-<k>"`), and its legend and the guide's size follow from that; this plan's cell leaves 4 px to spare per row at 366 × 318. **For the recording plan:** the key editor gains a picture for the `*` layer, the Corner HUD import leaves `musicStarKeys` at its defaults, and the letter preset's `G` (as `*`) is a layer key like `T` (as Enter).

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/shared/settings.test.ts`: in "the defaults are the HUD layout", `'/': 'none'` → `'/': 'reset_all'`; and add (import `STAR_LAYER_KEYS`):

```ts
test('the * layer has its defaults, and is checked key by key like the plain keys', () => {
  expect(DEFAULT_SETTINGS.musicStarKeys).toEqual({ '0': 'filter_down_big', '1': 'music_down_big', '2': 'low_down_big', '3': 'low_up_big', '4': 'music_up_big', '5': 'mid_down_big', '6': 'mid_up_big', '7': 'eq_kill', '8': 'high_down_big', '9': 'high_up_big', '.': 'filter_up_big', '/': 'none', '-': 'eq_reset', '+': 'music_bass_drop', enter: 'filter_center' });
  const s = sanitizeSettings({ musicStarKeys: { '9': 'clutch', '8': 'nonsense', '*': 'clutch', zzz: 'clutch' } });
  expect(Object.keys(s.musicStarKeys).sort()).toEqual([...STAR_LAYER_KEYS].sort()); expect(STAR_LAYER_KEYS).toHaveLength(15);
  expect(s.musicStarKeys['9']).toBe('clutch'); expect(s.musicStarKeys['8']).toBe('none'); expect(s.musicStarKeys['5']).toBe('mid_down_big');
  expect(sanitizeSettings({ musicStarKeys: 'no' }).musicStarKeys).toEqual(DEFAULT_SETTINGS.musicStarKeys);
});
test('a file from the preview (version 1) gets Reset all on /, and keeps what was chosen', () => {
  const preview = { version: 1, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'none', '8': 'clutch' } };
  const s = sanitizeSettings(preview);
  expect(s.musicKeys['/']).toBe('reset_all'); expect(s.musicKeys['8']).toBe('clutch'); expect(s.musicStarKeys).toEqual(DEFAULT_SETTINGS.musicStarKeys);
  expect(sanitizeSettings({ version: 1, musicKeys: { '/': 'clutch' } }).musicKeys['/']).toBe('clutch');
  // Saved by this version, a cleared / stays cleared.
  expect(sanitizeSettings({ version: 2, musicKeys: { '/': 'none' } }).musicKeys['/']).toBe('none');
});
```

`tests/unit/keys/pressTracker.test.ts`: `make` becomes `(macroKeys = false) => new PressTracker({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, macroKeys })`; the two other rule literals (in "a release pairs with its press after settings change" and "an unassigned Enter emits nothing") gain `musicStarKeys: DEFAULT_SETTINGS.musicStarKeys`; "repeats and unassigned keys emit nothing" builds its tracker as `new PressTracker({ ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'none' } })`, its assertions unchanged. Add (import `MOD_STAR`):

```ts
test("* held, then a key, sends the key's * layer action; * alone does nothing", () => {
  const t = make();
  expect(t.handle(ev('kp:*', true, 0))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 50))).toEqual([{ id: 'high_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:9', false, 90))).toEqual([{ id: 'high_up_big', phase: 'up' }]);
  expect(t.handle(ev('kp:*', false, 120))).toEqual([]);
  expect(t.handle(ev('kp:*', true, 1000))).toEqual([]); expect(t.handle(ev('kp:*', false, 1100))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 1200))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
test('every key of the * layer sends its default action, and / there has none', () => {
  const layer = [['8', 'high_down_big'], ['9', 'high_up_big'], ['5', 'mid_down_big'], ['6', 'mid_up_big'], ['2', 'low_down_big'], ['3', 'low_up_big'], ['0', 'filter_down_big'], ['.', 'filter_up_big'],
    ['1', 'music_down_big'], ['4', 'music_up_big'], ['7', 'eq_kill'], ['-', 'eq_reset'], ['+', 'music_bass_drop'], ['enter', 'filter_center']] as const;
  for (const [k, id] of layer) { const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev(`kp:${k}`, true, 10)), k).toEqual([{ id, phase: 'down' }]); expect(t.handle(ev(`kp:${k}`, false, 20)), k).toEqual([{ id, phase: 'up' }]); }
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:/', true, 10))).toEqual([]); expect(t.handle(ev('kp:/', false, 20))).toEqual([]);
});
test('a * layer key ends on its own release even when * came up first', () => { // Review Focus 2
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:4', true, 10))).toEqual([{ id: 'music_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:*', false, 300))).toEqual([]); expect(t.handle(ev('kp:4', false, 900))).toEqual([{ id: 'music_up_big', phase: 'up' }]);
  expect(t.handle(ev('kp:4', true, 1000))).toEqual([{ id: 'music_up', phase: 'down' }]);
});
test('keys the hook reports with the * bit use the * layer even if * is not down here', () => {
  const t = make(); expect(t.handle(ev('kp:7', true, 0, MOD_STAR))).toEqual([{ id: 'eq_kill', phase: 'down' }]);
  expect(t.handle(ev('kp:7', false, 50))).toEqual([{ id: 'eq_kill', phase: 'up' }]);
  expect(t.handle(ev('kp:/', true, 60, MOD_STAR))).toEqual([]); expect(t.handle(ev('kp:/', false, 70))).toEqual([]);
});
test("the first layer key held wins: Enter under * is the layer's Enter, and * under Enter is silent", () => {
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:enter', true, 10))).toEqual([{ id: 'filter_center', phase: 'down' }]);
  expect(t.handle(ev('kp:enter', false, 50))).toEqual([{ id: 'filter_center', phase: 'up' }]); expect(t.handle(ev('kp:*', false, 60))).toEqual([]);
  const u = make(); u.handle(ev('kp:enter', true, 0)); expect(u.handle(ev('kp:*', true, 10))).toEqual([]); expect(u.handle(ev('kp:9', true, 20))).toEqual([]);
  expect(u.handle(ev('kp:9', false, 30))).toEqual([]); expect(u.handle(ev('kp:*', false, 40))).toEqual([]); expect(u.handle(ev('kp:enter', false, 50))).toEqual([]);
});
test('* given an action of its own acts on a quick lone tap, as Enter does', () => {
  const t = new PressTracker({ ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '*': 'clutch' } });
  t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:*', false, 200))).toEqual([{ id: 'clutch', phase: 'down' }, { id: 'clutch', phase: 'up' }]);
  t.handle(ev('kp:*', true, 1000)); expect(t.handle(ev('kp:*', false, 1500))).toEqual([]);
  t.handle(ev('kp:*', true, 2000)); t.handle(ev('kp:9', true, 2010)); t.handle(ev('kp:9', false, 2020)); expect(t.handle(ev('kp:*', false, 2100))).toEqual([]);
});
test('with the * layer emptied and no action of its own, * is an ordinary unassigned key', () => {
  const empty = Object.fromEntries(Object.keys(DEFAULT_SETTINGS.musicStarKeys).map((k) => [k, 'none'])) as typeof DEFAULT_SETTINGS.musicStarKeys;
  const t = new PressTracker({ ...DEFAULT_SETTINGS, musicStarKeys: empty });
  expect(t.handle(ev('kp:*', true, 0))).toEqual([]); expect(t.handle(ev('kp:9', true, 10))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
test('with macro keys, Ctrl with * and then Ctrl with a key use the layer; Alt with the key does nothing', () => {
  const t = make(true); t.handle(ev('kp:*', true, 0, MOD_CTRL)); expect(t.handle(ev('kp:9', true, 10, MOD_CTRL))).toEqual([{ id: 'high_up_big', phase: 'down' }]);
  expect(t.handle(ev('kp:3', true, 20, MOD_ALT))).toEqual([]); expect(make().handle(ev('kp:*', true, 0, MOD_CTRL))).toEqual([]);
});
test('releaseAll lifts a held * layer action and forgets *', () => { // Review Focus 2
  const t = make(); t.handle(ev('kp:*', true, 0)); t.handle(ev('kp:9', true, 10));
  expect(t.releaseAll()).toEqual([{ id: 'high_up_big', phase: 'up' }]); expect(t.handle(ev('kp:9', false, 20))).toEqual([]); expect(t.handle(ev('kp:*', false, 30))).toEqual([]);
  expect(t.handle(ev('kp:9', true, 40))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
```

`tests/unit/keys/table.test.ts` becomes:

```ts
import { expect, test } from 'vitest';
import { MOD_CTRL } from '../../../src/keys/keyIds'; import { buildKeyTable } from '../../../src/keys/table'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const rules = (macroKeys = false) => ({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, macroKeys });
test('one entry per captured key: with the defaults, all sixteen', () => { const t = buildKeyTable(rules()); expect(t).toHaveLength(16); expect(t).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true }); expect(t).toContainEqual({ key: 'kp:/', mods: 0, numLockOff: true }); expect(t).toContainEqual({ key: 'kp:*', mods: 0, numLockOff: true }); });
test('macro keys add Ctrl entries that ignore Num Lock', () => { const t = buildKeyTable(rules(true)); expect(t).toHaveLength(32); expect(t).toContainEqual({ key: 'kp:8', mods: MOD_CTRL, numLockOff: false }); expect(t).toContainEqual({ key: 'kp:*', mods: MOD_CTRL, numLockOff: false }); });
test('plain entries come first, in keypad order, then the Ctrl entries', () => {
  const t = buildKeyTable(rules(true));
  expect(t.slice(0, 16).every((e) => e.mods === 0)).toBe(true);
  expect(t.slice(16).every((e) => e.mods === MOD_CTRL)).toBe(true);
  expect(t[0]?.key).toBe('kp:0');
  expect(t[15]?.key).toBe('kp:enter');
  expect(t[16]?.key).toBe('kp:0');
});
test('* is captured whenever its layer has an assignment or it has an action of its own, and an unassigned key is not', () => {
  const s = { ...rules(), musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'none' as const } };
  expect(buildKeyTable(s).some((e) => e.key === 'kp:/')).toBe(false); expect(buildKeyTable(s)).toContainEqual({ key: 'kp:*', mods: 0, numLockOff: true });
  const empty = Object.fromEntries(Object.keys(s.musicStarKeys).map((k) => [k, 'none'])) as typeof s.musicStarKeys;
  expect(buildKeyTable({ ...s, musicStarKeys: empty }).some((e) => e.key === 'kp:*')).toBe(false);
  expect(buildKeyTable({ ...s, musicStarKeys: { ...empty, '9': 'clutch' } })).toContainEqual({ key: 'kp:*', mods: 0, numLockOff: true });
  expect(buildKeyTable({ ...s, musicKeys: { ...s.musicKeys, '*': 'clutch' }, musicStarKeys: empty })).toContainEqual({ key: 'kp:*', mods: 0, numLockOff: true });
});
```

`tests/unit/main/hudMenu.test.ts`: the guide test becomes

```ts
test('the guide table lists every keypad key with its action label, then the * layer', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'music_normalize' } });
  const keys = guideKeys(s);
  expect(keys).toHaveLength(31);
  expect(keys.slice(0, 16).map((k) => k.key)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '/', '*', '-', '+', 'enter']);
  expect(keys).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
  expect(keys).toContainEqual({ key: 'enter', label: 'Toggle music filter' });
  expect(keys).toContainEqual({ key: '/', label: 'Normalize EQ and gain' });
  expect(keys).toContainEqual({ key: '*', label: 'Hold for the second line' });
  expect(keys).toContainEqual({ key: '*+9', label: 'Highs +6 dB' });
  expect(keys).toContainEqual({ key: '*+7', label: 'EQ kill toggle' });
  expect(keys).toContainEqual({ key: '*+enter', label: 'Filter to centre' });
  expect(keys).toContainEqual({ key: '*+/', label: 'No assignment' });
  expect(keys.some((k) => k.key === '*+*')).toBe(false);
  expect(guideKeys(sanitizeSettings(null)).find((k) => k.key === '/')).toEqual({ key: '/', label: 'Reset all' });
  const empty = Object.fromEntries(Object.keys(s.musicStarKeys).map((k) => [k, 'none']));
  expect(guideKeys(sanitizeSettings({ musicStarKeys: empty })).find((k) => k.key === '*')).toEqual({ key: '*', label: 'No assignment' });
  expect(guideKeys(sanitizeSettings({ musicKeys: { '*': 'clutch' } })).find((k) => k.key === '*')).toEqual({ key: '*', label: 'Clutch toggle' });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/shared/settings.test.ts tests/unit/keys tests/unit/main/hudMenu.test.ts`
Expected: FAIL — no `musicStarKeys`, `/` unassigned, keys under `*` act as plain keys, 14 table entries, 16 guide entries.

- [ ] **Step 3: Write the failing app tests**

`tests/app/hud.spec.ts` — the guide test keeps its two checks, closes in `finally`, and its `*` check changes:

```ts
test('the keybind guide opens with the HUD and shows the key table from the settings', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-key-9')).toContainText('Highs +1.92 dB'); await expect(guide.getByTestId('guide-key-enter')).toContainText('Toggle music filter');
    await expect(guide.getByTestId('guide-key-/')).toContainText('Reset all'); await expect(guide.getByTestId('guide-key-*')).toContainText('Hold for the second line');
    await guide.screenshot({ path: 'test-results/guide.png' });
  } finally { await h.close(); }
});
test('the guide shows the * layer on a second line of each key, with a legend, and nothing in it is cut off', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-star-9')).toHaveText('Highs +6 dB');
    await expect(guide.getByTestId('guide-star-7')).toHaveText('EQ kill toggle');
    await expect(guide.getByTestId('guide-star-enter')).toHaveText('Filter to centre');
    await expect(guide.getByTestId('guide-star-+')).toHaveText('Bass drop / boost');
    await expect(guide.getByTestId('guide-star-/')).toHaveText('');
    await expect(guide.getByTestId('guide-star-*')).toHaveCount(0);
    await expect(guide.getByTestId('guide-legend')).toHaveText('Second line: hold *');
    expect(await h.main<number[]>(`${GUIDE}.getSize()`)).toEqual([366, 318]);
    // Every cell, and everything in it, shows whole: nothing overflows its box.
    const cutOff = await guide.evaluate(() => [...document.querySelectorAll('.guide-head, .key, .key *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.getAttribute('data-testid') ?? el.className));
    expect(cutOff).toEqual([]);
    await guide.screenshot({ path: 'test-results/guide-star-layer.png' });
  } finally { await h.close(); }
});
```

`tests/app/keys.spec.ts`:

```ts
test('* held with a key makes a big move, * alone does nothing, and / brings everything home', async () => {
  const h = await launchApp();
  try {
    const hud = await h.windowByPath('/hud/'); await hud.bringToFront(); await hud.getByTestId('hud-root').click();
    const music = async () => (await h.engineState())!.music;
    await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
    await hud.keyboard.press('NumpadMultiply'); await new Promise((r) => setTimeout(r, 500)); expect(await high(h)).toBe(0);
    await hud.keyboard.down('NumpadMultiply'); await hud.keyboard.press('Numpad9'); await hud.keyboard.press('Numpad1'); await hud.keyboard.up('NumpadMultiply');
    await expect.poll(async () => { const m = await music(); return [m.eqHighDb, m.gainDb]; }).toEqual([6, -6]);
    await hud.keyboard.press('Numpad7'); await expect.poll(async () => (await music()).muted).toBe(true);
    await hud.keyboard.press('NumpadDivide');
    await expect.poll(async () => { const m = await music(); return [m.eqHighDb, m.gainDb, m.muted]; }).toEqual([0, 0, false]);
  } finally { await h.close(); }
});
```

`tests/app/globalKeys.spec.ts` (the TypeScript side of the hook's lines; the real hook is Task 4):

```ts
test('through the hook, * held then a key gives the * layer, and so does a key carrying the * bit', async () => {
  const f = fakeHelper(); const h = await launchOnHook(f);
  try {
    const entries = f.read().keyConfigs!.at(-1)!.entries;
    expect(entries).toContainEqual({ k: 'kp:*', m: 0, nl: true }); expect(entries).toContainEqual({ k: 'kp:/', m: 0, nl: true });
    f.send('{"k":"kp:*","m":0,"d":true}', '{"k":"kp:9","m":0,"d":true}', '{"k":"kp:9","m":0,"d":false}', '{"k":"kp:*","m":0,"d":false}');
    await expect.poll(() => high(h), LONG).toBeCloseTo(6, 5);
    f.send('{"k":"kp:3","m":32,"d":true}', '{"k":"kp:3","m":32,"d":false}');
    await expect.poll(async () => (await h.engineState())!.music.eqLowDb, LONG).toBeCloseTo(6, 5);
    f.send('{"k":"kp:/","m":0,"d":true}', '{"k":"kp:/","m":0,"d":false}');
    await expect.poll(async () => { const m = (await h.engineState())!.music; return [m.eqHighDb, m.eqLowDb]; }, LONG).toEqual([0, 0]);
  } finally { await h.close(); }
});
```

- [ ] **Step 4: Run them to see them fail**

Run: `npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts tests/app/keys.spec.ts tests/app/globalKeys.spec.ts`
Expected: the four new or changed tests FAIL (no second line, `*` cell says `No assignment`, `*`+`9` is a plain step, `kp:*` is not in the hook's table).

- [ ] **Step 5: Implement** the settings, `MOD_STAR`, `src/keys/layers.ts`, the tracker, the table, `guideKeys` and the guide page and cell CSS, as the Interfaces block says.

- [ ] **Step 6: Run everything**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass. Look at `test-results/guide-star-layer.png`: each key shows its name, its label and, smaller, its `*` line.

- [ ] **Step 7: Commit** — `git add src tests/unit tests/app/hud.spec.ts tests/app/keys.spec.ts tests/app/globalKeys.spec.ts && git commit -m "Put Reset all on / and the big moves on a held * layer, with a second line in the key guide"`

---

### Task 4: The `*` layer through the Windows hook

After Task 3 the `*` layer already works through the hook for keys that also have an action of their own: they are captured anyway, and MiniDJ sees `*` go down. Without this task, a key with nothing of its own would pass to the game while `*` is held, and a key pressed under a `*` that MiniDJ stopped tracking (a release-all while `*` stayed down) would be taken as a plain key. Ruling R-c9: under a held `*` the hook keeps every keypad key and marks it, as it does under Enter.

**Files:**
- Modify: `native/helper/src/decider.rs`, `tests/app/windows-e2e.spec.ts`

**Interfaces:**
- Produces (Rust, `decider.rs`): `pub const MOD_STAR: u8 = 32;` and a `star_swallowed: bool` beside `enter_swallowed`. On a press of a key not already down, with `armed` as now (switch on, Num Lock off): `under_enter` as now; `under_star = !under_enter && star_swallowed && key != KpMul && armed`; the key is looked up with `MOD_ENTER` or `MOD_STAR` added (the one that applies), and under either it is swallowed and emitted with that bit whether or not an entry exists. Only a layer key swallowed outside any layer starts its layer: `enter_swallowed` for Enter, `star_swallowed` for `*`. The release of `*` clears `star_swallowed`; `release_all` clears both. A `*` that is not captured starts nothing.
- Consumes: the TypeScript side reads the bit as `MOD_STAR` (Task 3); `isMods` already accepts 0–255.

- [ ] **Step 1: Write the failing Rust tests** (in `decider.rs`'s test module, which has `cfg`, `out`, `K8` and `PASS`)

```rust
  #[test] fn keys_under_star_never_leak() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:8", 0, true)])); let k9 = KeyId::Kp(9);
    assert_eq!(d.key(KeyId::KpMul, true, 0), Decision { swallow: true, emit: out(KeyId::KpMul, 0, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, true) }); assert_eq!(d.key(k9, false, 0), Decision { swallow: true, emit: out(k9, MOD_STAR, false) });
    assert_eq!(d.key(K8, true, MOD_CTRL), Decision { swallow: true, emit: out(K8, MOD_CTRL | MOD_STAR, true) }); d.key(K8, false, 0);
    assert_eq!(d.key(KeyId::KpMul, false, 0), Decision { swallow: true, emit: out(KeyId::KpMul, 0, false) }); assert!(!d.key(k9, true, 0).swallow);
  }
  #[test] fn the_first_layer_key_held_wins() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:enter", 0, true)])); let k9 = KeyId::Kp(9);
    d.key(KeyId::KpMul, true, 0);
    assert_eq!(d.key(KeyId::KpEnter, true, 0), Decision { swallow: true, emit: out(KeyId::KpEnter, MOD_STAR, true) });
    d.key(KeyId::KpMul, false, 0);
    assert_eq!(d.key(k9, true, 0), PASS); d.key(k9, false, 0); // Enter, pressed under *, started no layer of its own
    d.key(KeyId::KpEnter, false, 0); d.key(KeyId::KpEnter, true, 0);
    assert_eq!(d.key(KeyId::KpMul, true, 0), Decision { swallow: true, emit: out(KeyId::KpMul, MOD_ENTER, true) });
    assert_eq!(d.key(k9, true, 0), Decision { swallow: true, emit: out(k9, MOD_ENTER, true) });
    d.key(KeyId::KpEnter, false, 0); d.key(k9, false, 0);
    assert_eq!(d.key(KeyId::Kp(3), true, 0), PASS); // nor did * pressed under Enter
  }
  #[test] fn the_star_layer_ends_with_num_lock_the_switch_and_release_all() {
    let k9 = KeyId::Kp(9);
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true)])); d.key(KeyId::KpMul, true, 0); d.set_num_lock(true);
    assert_eq!(d.key(k9, true, 0), PASS);
    let mut e = Decider::new(false); e.set_config(cfg(&[("kp:*", 0, true)])); e.key(KeyId::KpMul, true, 0);
    let mut off = cfg(&[("kp:*", 0, true)]); off.switch_on = false; e.set_config(off); assert_eq!(e.key(k9, true, 0), PASS);
    let mut f = Decider::new(false); f.set_config(cfg(&[("kp:*", 0, true)])); f.key(KeyId::KpMul, true, 0);
    assert_eq!(f.release_all(), vec![KeyOut { key: KeyId::KpMul, mods: 0, down: false }]); assert_eq!(f.key(k9, true, 0), PASS);
  }
  #[test] fn a_star_that_is_not_captured_starts_no_layer() {
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:8", 0, true)]));
    assert_eq!(d.key(KeyId::KpMul, true, 0), PASS); assert_eq!(d.key(KeyId::Kp(9), true, 0), PASS); assert_eq!(d.key(K8, true, 0), Decision { swallow: true, emit: out(K8, 0, true) });
  }
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd native/helper && cargo test decider`
Expected: compile error, `MOD_STAR` not defined (after it is added alone: `keys_under_star_never_leak` and `the_first_layer_key_held_wins` fail).

- [ ] **Step 3: Implement** the rules of the Interfaces block in `Decider::key` and `release_all`.

- [ ] **Step 4: Run** `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc` — Expected: all pass; the Windows check compiles. (Checked on a scratch copy: the 15 decider tests pass.)

- [ ] **Step 5: The runner check.** In `tests/app/windows-e2e.spec.ts` add beside `isKp9` (the scan codes are `cli.rs` `SendKey::codes`):

```ts
/** Keypad * (not Print Screen, the extended key that shares its scan code) and keypad / (the extended one). */
const isKpMul = (e: WitnessEvent) => e.scan === 0x37 && (e.flags & 1) === 0;
const isKpDiv = (e: WitnessEvent) => e.scan === 0x35 && (e.flags & 1) === 1;
```

and in "keypad keys work with another window in front, and only when armed", right after `expect(whileArmed.filter(isKp9)).toEqual([]);`:

```ts
    // The * layer through the real hook: * held, then 9, raises the treble 6 dB; / alone brings everything home;
    // then 9 again, so that the Num Lock checks below start from 1.92 as before. None of these keys reaches the window in front.
    from = witness.events.length;
    sendKeys('kpmul:down', 'kp9', 'kpmul:up'); await expect.poll(() => treble()).toBeCloseTo(7.92, 1);
    sendKeys('kpdiv'); await expect.poll(() => treble()).toBeCloseTo(0, 1);
    sendKeys('kp9'); await expect.poll(() => treble()).toBeCloseTo(1.92, 1);
    await sleep(500);
    const withStar = witness.events.slice(from);
    say(`the witness saw, with the * layer and /: ${keysText(withStar)}`);
    expect(withStar.filter((e) => isKpMul(e) || isKpDiv(e) || isKp9(e))).toEqual([]);
```

The test's name does not change, so the workflow's lists stay as they are.

- [ ] **Step 6: Verify** `npm run typecheck`, and `npx playwright test --config playwright.e2e.config.ts --list` lists the keypad test. It runs on the Windows runner (Task 6's green run).

- [ ] **Step 7: Commit** — `git add native/helper/src/decider.rs tests/app/windows-e2e.spec.ts && git commit -m "Keep every keypad key under a held * from other apps, as under Enter, and check the * layer on the runner"`

---

### Task 5: A look of its own

The owner: "design is essentially the same as the other repo... don't just follow it — general structure is good though". Ruling R-c4 (and R-c12 for the colours of words). The structure, every position, every size and every `data-testid` stay; the visual language changes. The positions in `LAYOUT` and `SOURCE` are kept, so the layout tests keep their meaning (and the tape plan's Task 9 positions stay valid).

**Files:**
- Modify: `src/renderer/hud/hud.css`, `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `src/renderer/guide/main.tsx`, `scripts/make-icon.mjs`, `resources/icon.png`, `resources/icon.ico`
- Create: `tests/unit/renderer/look.test.ts`
- Test: `tests/unit/renderer/format.test.ts`, `tests/unit/resources/icon.test.ts`, `tests/app/hud.spec.ts`

**Interfaces:**
- Produces: the tokens, on `:root` in `hud.css`, replacing all of the old ones:

| Token | Value | Use |
| --- | --- | --- |
| `--body` | `#141311` | the HUD's and the guide's body (graphite, slightly warm) |
| `--panel` | `#1d1b18` | raised parts: the header band, key caps, a hovered close button |
| `--edge` | `#3a3631` | the window's hairline border, key cap borders, the view button |
| `--rule` | `#2c2925` | hairline rules; unassigned and Num cells' borders |
| `--ivory` | `#f2ecdf` | text, values, a centred filter's centre segment |
| `--legend` | `#a39a8b` | labels (HIGH, MID, LOW, FILT, the section line, the footer), quiet text, the guide's second line, the ladders' centre segment |
| `--dim` | `#5f5850` | a filter that is off; unassigned keys |
| `--led-off` | `#2b2824` | unlit segments; the status light when not live |
| `--hot` | `#ff5a1f` | vermilion, the one accent: the music channel's lit segments, its meter, the gain, the status light when live, the guide's key names |
| `--amber` | `#ffb020` | warnings |
| `--red` | `#ff4d5e` | errors only |
| `--font` | `Bahnschrift, 'Segoe UI Variable Text', 'Segoe UI', Arial, system-ui, sans-serif` | everything (written exactly so; the view button keeps `'Segoe UI Symbol'` first for its arrows) |

- Produces (`format.ts`): `STATUS_COLOUR: Record<StatusText, string>`, moved here from `Hud.tsx`: `PLAYING` → `var(--ivory)`; `STARTING` → `var(--legend)`; `CLUTCH`, `MUTED`, `NO SOUND`, `CHECK OUTPUT` → `var(--amber)`; `NO INPUT`, `NO CABLE`, `NO SPEAKERS`, `MIC BLOCKED`, `NO GUARD`, `NOT SET UP`, `HELPER LOST`, `AUDIO STOPPED · RESTART MINIDJ` → `var(--red)`. `BADGE_COLOUR`: `KEYPAD ARMED` → `var(--ivory)`, `NUM LOCK ON` → `var(--amber)`, `KEYPAD OFF` → `var(--legend)`, `KEYS UNAVAILABLE` → `var(--red)`.
- Produces (`format.ts`): `METER_SEGMENTS = 24`; `LADDER_SIDE_SEGMENTS = 12`; `meterSegmentsLit(fraction: number): number` — `Math.round(fraction × 24)` for a fraction clamped to 0…1, 0 for anything not above 0 (NaN too); `ladderLit(value: number | null, limit: number): number` — the signed count of lit segments on one side of a centre-origin ladder, `sign × Math.round(min(|value|, limit) / limit × 12)`, and 0 (never −0) for `null`, NaN or anything that rounds to none.
- Produces (`Hud.tsx`), at the old elements' places:
  - The panel: `--body`, a 1 px `--edge` border, radius **6 px** in both views (`LAYOUT.*.radius`). A header band from the top to the first rule in `--panel`. Rules 1 px `--rule`.
  - The status light (`status-dot`, `data-live` as now): 6 × 6, radius 1.5 px; `--hot` with a 6 px `--hot` glow when live, `--led-off` otherwise.
  - The title (`hud-title`): `MINIDJ` in `--ivory`, then ` · MUSIC` in `--legend` in a `<span>` (the element's text stays `MINIDJ · MUSIC`); weight 600; no letter spacing (the compact header has little room).
  - The view button: 18 × 18, radius 3 px, `--edge` border; hover border `--legend`.
  - Source block: the name `--ivory` 600; the gain `--hot` 600 (`--legend` with no engine); the status in `STATUS_COLOUR`; `3-BAND EQ` 11 px `--legend` 600 with `0.08em` letter spacing (as HIGH, MID, LOW and FILT).
  - Ladders in place of the bars: a box at the old track's place (x `rows.left`…`rows.right`, top `y − 4`, height 8) holding `2 × LADDER_SIDE_SEGMENTS + 1` = 25 `<i class="seg">` in a grid (gap 2 px, 1 px in the compact view): index 12 is `seg mid`, lit ones are `seg on`. The box carries the test id: `eq-high-ladder`, `eq-mid-ladder`, `eq-low-ladder` (new) and `filter-track` (as now). EQ: lit `--hot`, centre `--legend`. Filter: lit `--hot` while the filter is effective, `--dim` while it is off; centre `--ivory` when centred, `--legend` otherwise. Unlit segments `--led-off`.
  - The meter: a box at the old track's place (x 132…344, top 80, height 9) whose children are a row (`<div class="meter-row">`) of `METER_SEGMENTS` unlit `<i class="seg">`, and `meter-fill` (absolute, full height, `overflow: hidden`) holding a second row of `METER_SEGMENTS` `<i class="seg">` in `--hot`, as wide as the box, so that its segments sit over the unlit ones. The animation loop writes `meter-fill`'s width as `(meterSegmentsLit(shown) × 100 / 24).toFixed(1) + '%'`, only when it changes; with equal segments and gaps the edge of k/24 of the width falls in the gap after segment k, so only whole segments light. It keeps its rise, fall and rest rules.
  - Values in `--ivory` (`--legend` for `—`); the footer in `--legend`.
- Produces (guide): body `--body`, border `--edge`, radius 6 px; key caps `--panel` with a 1 px `--edge` border, radius 4 px; key names `--hot` weight 600; labels `--ivory`; the second line and the legend `--legend`; unassigned cells transparent with a `--rule` border and `--dim` text; the Num cell a dashed `--rule` border with `--legend` text. The cell's sizes from Task 3 stay.
- Produces (icon): `scripts/make-icon.mjs` draws the same four bars in `--hot` (`[0xff, 0x5a, 0x1f]`) on `--body` (`[0x14, 0x13, 0x11]`); `npm run icon` writes `resources/icon.png` and `resources/icon.ico`.
- **For the plans that follow:** HUD text and marks take these tokens only, with red kept for faults. The tape plan's Task 9 colours its line with `hot` where it says "green", `legend` for "muted" and `amber` for "orange"; the footer's `● LIVE N` (streaming plan, "green") and `● REC m:ss` (recording plan, "red") are `--hot`, and `○ REC` ("muted") is `--legend`.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/renderer/format.test.ts` (add `ladderLit, LADDER_SIDE_SEGMENTS, meterSegmentsLit, METER_SEGMENTS, STATUS_COLOUR` to its import):

```ts
test('the meter lights whole segments: 24 over -60 to 0 dB', () => {
  expect(METER_SEGMENTS).toBe(24);
  expect([0, 0.02, 0.021, 0.5, 0.99, 1, 2, -1, Number.NaN].map(meterSegmentsLit)).toEqual([0, 0, 1, 12, 24, 24, 24, 0, 0]);
});
test('a ladder lights one segment a side per twelfth of its range, from the centre', () => {
  expect(LADDER_SIDE_SEGMENTS).toBe(12);
  expect(ladderLit(1.92, 12)).toBe(2); expect(ladderLit(-3.84, 12)).toBe(-4); expect(ladderLit(12, 12)).toBe(12); expect(ladderLit(-99, 12)).toBe(-12);
  expect(ladderLit(0.5, 12)).toBe(1); expect(ladderLit(0.4, 12)).toBe(0); expect(ladderLit(-0.4, 12)).toBe(0); expect(ladderLit(null, 12)).toBe(0); expect(ladderLit(Number.NaN, 12)).toBe(0);
  expect(ladderLit(-3, 12)).toBe(-3); expect(ladderLit(6, 12)).toBe(6);
});
test('the status is ivory while all is well, amber for what a key or a click fixes, red for faults', () => {
  expect(STATUS_COLOUR).toEqual({
    PLAYING: 'var(--ivory)', STARTING: 'var(--legend)', CLUTCH: 'var(--amber)', MUTED: 'var(--amber)', 'NO SOUND': 'var(--amber)', 'CHECK OUTPUT': 'var(--amber)',
    'NO INPUT': 'var(--red)', 'NO CABLE': 'var(--red)', 'NO SPEAKERS': 'var(--red)', 'MIC BLOCKED': 'var(--red)', 'NO GUARD': 'var(--red)', 'NOT SET UP': 'var(--red)', 'HELPER LOST': 'var(--red)', 'AUDIO STOPPED · RESTART MINIDJ': 'var(--red)',
  });
  expect(BADGE_COLOUR).toEqual({ 'KEYPAD ARMED': 'var(--ivory)', 'NUM LOCK ON': 'var(--amber)', 'KEYPAD OFF': 'var(--legend)', 'KEYS UNAVAILABLE': 'var(--red)' });
});
```

`tests/unit/renderer/look.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').toLowerCase();
test('nothing of the Corner HUD’s look is left in the HUD or the guide', () => {
  const old = ['#0d131d', '#17212f', '#354457', '#e7edf5', '#8e9bad', '#273443', '#54d7b6', '#6ca7ea', '#eea35b', '#ff7474', '--bg', '--text', '--muted', '--track', '--green', '--blue', '--orange', '--tick', '--border'];
  for (const file of ['src/renderer/hud/hud.css', 'src/renderer/hud/Hud.tsx', 'src/renderer/hud/format.ts', 'src/renderer/guide/main.tsx']) {
    const text = read(file);
    for (const o of old) expect(text.includes(o), `${file} still has ${o}`).toBe(false);
  }
  expect(read('src/renderer/hud/hud.css')).toContain("--font: bahnschrift, 'segoe ui variable text', 'segoe ui', arial, system-ui, sans-serif;");
});
```

`tests/unit/resources/icon.test.ts`, beside the existing test:

```ts
test('the icon is the four bars in vermilion on graphite', () => {
  const ico = readFileSync(new URL('../../../resources/icon.ico', import.meta.url));
  const at = ico.readUInt32LE(6 + 2 * 16 + 12); // the 48-pixel image: a bitmap, bottom row first, BGRA
  const px = (x: number, y: number) => { const o = at + 40 + ((47 - y) * 48 + x) * 4; return [ico[o + 2], ico[o + 1], ico[o]]; };
  expect(px(0, 0)).toEqual([0x14, 0x13, 0x11]); expect(px(41, 30)).toEqual([0xff, 0x5a, 0x1f]); // a corner, and inside the tallest bar
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/renderer tests/unit/resources`
Expected: FAIL — no `STATUS_COLOUR` or segment functions, the old palette in the files, the icon's corner `[0x17, 0x21, 0x2f]` and bar `[0x54, 0xd7, 0xb6]`.

- [ ] **Step 3: Write the failing app test** in `tests/app/hud.spec.ts` (the file's `wav`, `HUD`, `ENGINE` helpers):

```ts
test('the HUD and the guide have a look of their own: graphite, ivory, vermilion LED ladders, Bahnschrift', async () => {
  const h = await launchApp({ fakeCapture: wav }); const hud = await h.windowByPath('/hud/'); const guide = await h.windowByPath('/guide/');
  try {
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
    const tokens = await hud.evaluate(() => { const s = getComputedStyle(document.documentElement); return Object.fromEntries(['--body', '--panel', '--edge', '--rule', '--ivory', '--legend', '--dim', '--led-off', '--hot', '--amber', '--red'].map((n) => [n, s.getPropertyValue(n).trim()])); });
    expect(tokens).toEqual({ '--body': '#141311', '--panel': '#1d1b18', '--edge': '#3a3631', '--rule': '#2c2925', '--ivory': '#f2ecdf', '--legend': '#a39a8b', '--dim': '#5f5850', '--led-off': '#2b2824', '--hot': '#ff5a1f', '--amber': '#ffb020', '--red': '#ff4d5e' });
    const css = (testId: string, prop: string) => hud.getByTestId(testId).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
    expect(await css('hud-root', 'background-color')).toBe('rgb(20, 19, 17)'); expect(await css('hud-root', 'border-top-left-radius')).toBe('6px');
    expect(await hud.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^Bahnschrift, /);
    expect(await css('status-text', 'color')).toBe('rgb(242, 236, 223)');
    // The meter: 24 segments, the lit ones vermilion, and only whole segments light.
    const meter = await hud.getByTestId('meter-fill').evaluate((el) => ({ lit: el.querySelectorAll('.seg').length, under: el.parentElement!.querySelectorAll(':scope > .meter-row > .seg').length, colour: getComputedStyle(el.querySelector('.seg')!).backgroundColor }));
    expect(meter).toEqual({ lit: 24, under: 24, colour: 'rgb(255, 90, 31)' });
    const filled = () => hud.getByTestId('meter-fill').evaluate((el) => parseFloat((el as HTMLElement).style.width || '0') / (100 / 24));
    await expect.poll(filled, { timeout: 5000 }).toBeGreaterThan(0);
    const n = await filled(); expect(Math.abs(n - Math.round(n))).toBeLessThan(0.03);
    // The ladders, from states sent here: stop the engine's, and wait out the bus's stale notice.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const show = (music: object, problem: string | null = null) => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, music: { ...s.engine.music, ...${JSON.stringify(music)} } }; s.routing = { ...s.routing, problem: ${JSON.stringify(problem)} }; ${HUD}.webContents.send("ui:state", s); })()`);
    const ladder = (testId: string) => hud.getByTestId(testId).evaluate((el) => {
      const segs = [...el.querySelectorAll('.seg')]; const mid = segs.findIndex((s) => s.classList.contains('mid'));
      const on = segs.flatMap((s, i) => (s.classList.contains('on') ? [i - mid] : []));
      return { count: segs.length, mid, on, colour: on.length ? getComputedStyle(segs[on[0]! + mid]!).backgroundColor : null };
    });
    await show({ eqHighDb: 3.84, eqMidDb: -12, eqLowDb: 0, filterPos: -3, filterOn: true });
    await expect(hud.getByTestId('eq-high-value')).toHaveText('+3.8');
    expect(await ladder('eq-high-ladder')).toEqual({ count: 25, mid: 12, on: [1, 2, 3, 4], colour: 'rgb(255, 90, 31)' });
    expect(await ladder('eq-mid-ladder')).toEqual({ count: 25, mid: 12, on: [-12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1], colour: 'rgb(255, 90, 31)' });
    expect(await ladder('eq-low-ladder')).toEqual({ count: 25, mid: 12, on: [], colour: null });
    expect(await ladder('filter-track')).toEqual({ count: 25, mid: 12, on: [-3, -2, -1], colour: 'rgb(255, 90, 31)' });
    await show({ filterPos: -3, filterOn: false }); await expect.poll(async () => (await ladder('filter-track')).colour).toBe('rgb(95, 88, 80)');
    await show({}, 'no-cable'); await expect(hud.getByTestId('status-text')).toHaveText('NO CABLE'); expect(await css('status-text', 'color')).toBe('rgb(255, 77, 94)');
    await show({}, 'not-following'); await expect(hud.getByTestId('status-text')).toHaveText('CHECK OUTPUT'); expect(await css('status-text', 'color')).toBe('rgb(255, 176, 32)');
    await hud.screenshot({ path: 'test-results/hud-look-large.png' });
    // The guide: the same body, vermilion key names, the second line in the legend colour.
    expect(await guide.getByTestId('guide-root').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(20, 19, 17)');
    expect(await guide.getByTestId('guide-key-9').evaluate((el) => getComputedStyle(el.querySelector('.key-name')!).color)).toBe('rgb(255, 90, 31)');
    expect(await guide.getByTestId('guide-star-9').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(163, 154, 139)');
    await guide.screenshot({ path: 'test-results/guide-look.png' });
    // The compact view: the same ladders.
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await show({ eqHighDb: 3.84, eqMidDb: -12, eqLowDb: 0, filterPos: -3, filterOn: true });
    await expect.poll(async () => (await ladder('eq-high-ladder')).on).toEqual([1, 2, 3, 4]);
    await hud.screenshot({ path: 'test-results/hud-look-compact.png' });
  } finally { await h.close(); }
});
```

- [ ] **Step 4: Run it to see it fail**

Run: `npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts -g "a look of their own"`
Expected: FAIL at the tokens (the old ones are there).

- [ ] **Step 5: Implement** the tokens and styles, `STATUS_COLOUR` and the segment functions in `format.ts`, the ladders, meter, band, light and title in `Hud.tsx`, the guide's styles, and the icon's two colours; run `npm run icon`.

- [ ] **Step 6: Run everything**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, the existing layout tests included ("long filter texts fit beside the bar", "every routing problem fits before the meter", the compact status, the keys-unavailable badge). Look at `test-results/hud-look-large.png`, `hud-look-compact.png` and `guide-look.png`: a graphite body, vermilion segments, ivory and warm-grey text, nothing overlapping. (On Linux the text falls back to Arial's metrics, wider than Bahnschrift, so what fits here fits on Windows.)

- [ ] **Step 7: Commit** — `git add src/renderer scripts/make-icon.mjs resources/icon.png resources/icon.ico tests/unit/renderer tests/unit/resources/icon.test.ts tests/app/hud.spec.ts && git commit -m "Give the HUD and the key guide a look of their own: graphite, ivory, vermilion LED ladders and Bahnschrift"`

---

### Task 6: Hand-over (done by the controller after the green run)

**Files:** `README.md`, `docs/preview-checklist.md`, `docs/windows-proofs.md`, this plan's amendments.

- [ ] **Step 1:** Push, and get CI (linux, windows) and Windows proofs (proofs, installer, e2e fresh, preinstalled, declined) green on one commit; the installer artifact (`MiniDJ-Setup`) of that run is what the owner gets. "The HUD announces every change of visibility" fails about 1 run in 10 on the tree before this plan too ("Target page, context or browser has been closed"): rerun it before calling a run red. "The session ending switches the cable off at once" failed twice in about 20 scratch runs of these changes and never in 18 runs of the tree before them; nothing here touches routing, but if it fails on the branch, look at it before handing over. Note either in the amendments.
- [ ] **Step 2:** `docs/windows-proofs.md`: the run's number, commit and machine image, and what the keypad test's `*` lines showed (the treble at 7.92 and back, and what the witness saw).
- [ ] **Step 3:** `README.md`: the key table (`/` Reset all: the EQ to zero, the filter centred and on, the volume to 0 dB, mute, clutch and the fade off, in one press; `*`: hold it, then press a key); a second table, "Key, with `*` held", with the big moves (6 dB on the EQ and the volume, 4 filter steps), `7` EQ kill and back, `-` EQ reset, `+` bass drop and boost, `Enter` filter to centre, and that `*` alone does nothing; the hold wording ("Holding a key turns the control steadily, about two seconds from the middle to either end, after a quarter of a second; it stays where it stops"); the key guide's second line; and in "What the HUD tells you", in plain words: the small light by the title is lit (orange-red) while music comes through MiniDJ, amber words need a key or a click, red ones mean something is wrong.
- [ ] **Step 4:** `docs/preview-checklist.md`: item 5 with the new pace; new items in plain words: a held key turns steadily, about two seconds from the middle to the top, and never speeds up; `/` brings everything home in one press without a click (try it muted, with the clutch down and the filter off); `*` with each key does its big move, and `*` alone does nothing; `*`+`7` kills the EQ and again brings it back; `*`+`Enter` centres the filter; with a game in front, neither `*` nor a key pressed under it reaches the game; the new look is readable at your display scaling, the numbers show in Windows' Bahnschrift (square-cut figures), and the guide's second line is readable. In the hand-over notes, "Differences from the Corner HUD": the bass drop now has a key (`*`+`+`), normalize still has none, and the look is MiniDJ's own.
- [ ] **Step 5:** This plan's "Amendments made during execution" lists what changed while carrying it out. Commit and push.

## Rulings

- **R-c1 Faster holds.** `holdSecondsCentreToEnd` 2 (was 6) and `holdDelaySeconds` 0.25 (was 0.35), steady, no acceleration: EQ 6 dB/s, filter 6 positions/s, volume 18 dB/s. This replaces the spec's "about six seconds" (sections 5 and 13); "it does not speed up" stands. The settings clamps stay. *Cost if wrong:* a slow sweep needs a lighter touch, since a 2 s hold now crosses half the range; anyone who wants the old pace sets the two values back (in `settings.json` until the settings window arrives with the recording plan).
- **R-c2 Reset on `/`.** A new action, `reset_all` ("Reset all"): the EQ bands to 0, the filter to centre and switched on, the volume to 0 dB, mute, clutch and the clutch fade off, each eased, in one press. *Cost if wrong:* one press undoes everything, a deliberate mute or a low volume included, and the music comes back at 0 dB within 0.06 s; moving it onto the `*` layer would be one line of defaults.
- **R-c3 Big moves on a held `*` layer.** `*` held, then a key, with the defaults in Global Constraints; `*` alone does nothing; `musicStarKeys` holds the layer and is assignable like `musicKeys`; `*` is captured whenever its layer has an assignment; a layer key's release ends its action even after `*` came up; the guide shows the layer as a second line. *Cost if wrong:* `*` is a shift key now: a user who wants it as a plain key clears the layer, and then it is an ordinary key again.
- **R-c4 A look of its own.** The spec's "the look carries over from the current HUD: dark navy, …, Segoe UI" (section 5, "The HUD window") is replaced: a hardware mixer's graphite, ivory and one vermilion accent, segmented LED ladders, Bahnschrift with Segoe UI Variable and system fallbacks, a 6 px radius, hairline rules; structure, sizes and test ids kept. *Cost if wrong:* the owner may not like the colours; each is one token, and nothing else depends on them. Bahnschrift ships with Windows 10 (since 1709) and 11; where it is missing the fallbacks are wider, and the layout was checked with a wider font.
- **R-c5 Order.** This plan runs before streaming and before the rest of the tape plan. *Cost if wrong:* run the other way, the tape plan's Task 7 would build its Enter layer without the shared layer module and its Task 9 would colour with names that no longer exist; both would be redone here.
- **R-c6 Big moves act once per press**, from where the control is heading (so they add to a tap in flight), end a hold on that control, and do not repeat or turn while held; a big filter move stops on the centre, as the plain filter keys do. *Cost if wrong:* crossing from low-pass to high-pass takes two presses, and holding `*`+`9` raises the highs once (holding plain `9` turns them).
- **R-c7 The EQ kill's memory.** It remembers the three bands' targets at the kill; the second press brings those back, whatever was moved meanwhile; EQ reset, Reset all and normalize forget it; it is not shown on the HUD (the rows read −12.0) and not carried over an engine restart (the bands are, at −12). *Cost if wrong:* after an engine restart while killed, the next `*`+`7` kills again instead of bringing back; a nudge made while killed is undone by the bring-back.
- **R-c8 One rule for both layer keys.** Enter and `*`: a quick lone tap gives the key's own action on release; held, it gives its layer to keys pressed meanwhile; the first layer key held wins; a layer key with nothing on its layer and no action of its own is an ordinary key. Enter's layer stays empty until the tape plan's Task 7 fills it. *Cost if wrong:* an action given to `*` itself acts only on a quick tap, as Enter's does today (a held action on `*` would not hold).
- **R-c9 The hook keeps every keypad key under a held `*`** (bit 32, `MOD_STAR`), as under Enter, while armed. *Cost if wrong:* a keypad key with nothing on the layer, pressed while `*` is held, is kept from the game too and does nothing.
- **R-c10 Settings version 2 moves a preview's file.** A file whose version is not 2 has its `/` taken from `none` to `reset_all` and hold timings of exactly 0.35 s and 6 s taken to the new ones; every other value stays. *Cost if wrong:* someone who had typed exactly those old timings into a preview's file by hand gets the new ones.
- **R-c11 The guide stays 366 × 318.** The key name sits beside the first line of its label, the `*` line follows in 9 px type, the legend sits in the header, and the `*` cell reads "Hold for the second line". Measured: the paused plan's 366 × 360 with stacked lines overflowed two-line labels by up to 13 px on Linux; this cell leaves 4 px per row. *Cost if wrong:* small text on the second line; the tape plan's third line needs a taller guide.
- **R-c12 Colours of words.** PLAYING and KEYPAD ARMED are ivory (the accent is the light, the meter, the ladders, the gain and the guide's key names); MUTED, CLUTCH, NO SOUND, CHECK OUTPUT and NUM LOCK ON are amber; faults are a rose red, `#FF4D5E`, kept apart from the vermilion. The app and tray icon take the palette: the same four bars, vermilion on graphite. *Cost if wrong:* MUTED was red before and now reads as a warning; the icon changes its look.
- **R-c13 Labels.** `Highs −6 dB`, `Highs +6 dB`, `Mids −6 dB`, `Mids +6 dB`, `Bass −6 dB`, `Bass +6 dB`, `Filter 4 darker`, `Filter 4 brighter`, `Music −6 dB`, `Music +6 dB`, `EQ kill toggle`, `EQ reset`, `Filter to centre`, `Reset all`: short enough for one 9 px line in a key cell. *Cost if wrong:* wording only; each is one string.

## Amendments made during execution

- **Pre-flight (R-pf6).** A fresh reader built Tasks 1–4 in a scratch copy and found nine small points, none blocking: two Rust tests that could not fail first now press `9` under `*` first; timing margins raised (the hold rate over 1 s, 600 ms, 2000 ms waits); a real-hook proof for the `*` layer (P20); a layer key with refused modifiers starts no layer; Task 3's guide rules use the new tokens; the kill's memory is fields and a flag; two wording fixes.
- **Task 2 (R-c14, R-c15, R-c15b).** The review measured a one-sample step when the filter crossed its centre at speed (MusicFilter switched low-pass/high-pass once per 32-sample block). The side change is now seamless (the blend ramps per sample), and dial moves of more than 4 positions, judged from where the dial is, ease over 0.15 s. *Cost if wrong:* a tap pressed during a fast dial move takes 0.15 s.
- **Task 3 (R-c16).** A layer bit from the hook counts only while that layer's own key is not held in the tracker, so a `*` pressed under Enter (or the reverse) never leaves a stale layer behind. A test pins that a held big-move key acts once.
- **Task 5 (R-c18).** The row labels HIGH/MID/LOW/FILT stay 13/12 px; only the section line is 11 px. *Cost if wrong:* slightly larger labels than the plan's text.
- **Runner (R-c17).** The kill and crash tests accept taskkill's exit 128 when its report shows the root of MiniDJ's process tree ended (tests/support/taskkill.ts, unit-tested on the real output of run 46533426083), and still check that MiniDJ ended and the music came back.
- **Final review fix wave (R-c19, R-c19b).** Reset all from a filter that is off centres the dial silently before switching it on; EQ moves of more than 12 dB (summed over the bands for the kill, its restore, EQ reset and Reset all) ease over 0.15 s, so a bass boost killed does not zipper (a 60 Hz click test); firmer test checks; the key-guide fit is checked on the Windows runner too. *Cost if wrong:* those resets take 0.15 s instead of 0.06 s.
- **Green run:** 46541914030 (Windows proofs #57) and CI #112 on commit 73acab7.

- Task 3: `KEY_LAYERS` in `src/keys/layers.ts` and the guide's `guide-enter-<k>` ids are what the paused tape plan's Task 7 reuses (its `guide-layer-<k>` becomes `guide-enter-<k>`); a layer key pressed with modifiers a plain key would not accept is silent and starts no layer.
