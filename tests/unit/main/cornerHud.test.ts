import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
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

test("the import leaves the other steps' settings as they are", () => {
  const base = sanitizeSettings({ loopEnd: 'continue', holdLatch: true, stream: { kbps: 320, cap: 10, lan: true, dj: 'Night' } }); const s = importCornerHud(full, base).settings;
  expect(s.musicEnterKeys).toEqual(base.musicEnterKeys); expect([s.loopEnd, s.holdLatch, s.stream]).toEqual([base.loopEnd, base.holdLatch, base.stream]);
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

// The whole-step review, M-3: the file is another program's, and what it holds reaches a message box.
test('a hostile file: only F-key names, at most twelve, and a monitor up to Monitor 16 reach the message', () => {
  const g: Record<string, string> = {};
  for (let i = 0; i < 3000; i++) g[`NotAKey${i}\nInjected line ${i}`] = 'high_up';
  for (const f of ['F1', 'f2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'F25', 'F99', 'F100', 'F1']) g[f] = 'clutch';
  g.HOME = 'clutch';
  const r = importCornerHud({ music_g_actions: g, monitor_index: 1e21 }, sanitizeSettings({}));
  const m = cornerHudMessage(r);
  expect(r.notCopied).toContain('F keys other than F13 to F24 (F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12 and 2 more).');
  expect(m.detail).not.toMatch(/NotAKey|Injected|HOME|F100/); expect(m.detail.length).toBeLessThan(1000); expect(m.detail.split('\n').length).toBeLessThan(20);
  expect(r.settings.hud.monitor).toBe(0); expect(r.copied.some((c) => c.startsWith('The monitor'))).toBe(false);
  expect(importCornerHud({ monitor_index: 15 }, DEFAULT_SETTINGS).copied).toContain('The monitor (Monitor 16)');
  expect(importCornerHud({ monitor_index: 16 }, DEFAULT_SETTINGS).settings.hud.monitor).toBe(0);
  // The button's path: the whole result as one patch is still accepted (it is always sanitised).
  expect(r.settings).toEqual(sanitizeSettings(r.settings));
});

test('the byte-order mark is written as an escape in the source, which an editor cannot strip unseen', () => {
  expect(readFileSync(join(import.meta.dirname, '../../../src/main/cornerHud.ts'), 'utf8')).not.toContain('﻿');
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
