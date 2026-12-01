import { expect, test } from 'vitest';
import { MOD_CTRL } from '../../../src/keys/keyIds'; import { buildKeyTable } from '../../../src/keys/table'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const rules = (macroKeys = false) => ({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, musicMacroKeys: DEFAULT_SETTINGS.musicMacroKeys, macroKeys });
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
test('Enter is captured whenever the layer has an assignment', () => {
  const s = { ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, enter: 'none' as const } };
  expect(buildKeyTable(s)).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true });
  const none = { ...s, musicEnterKeys: Object.fromEntries(Object.keys(s.musicEnterKeys).map((k) => [k, 'none'])) as typeof s.musicEnterKeys };
  expect(buildKeyTable(none).some((e) => e.key === 'kp:enter')).toBe(false);
});
test('macro keys add Ctrl+Home and the assigned F keys after the Ctrl entries, ignoring Num Lock, and only while macro keys are on', () => {
  const s = { ...rules(true), musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, home: 'clutch' as const, f13: 'high_up' as const, f20: 'music_mute' as const } };
  const n = buildKeyTable(rules(true)).length; // the keypad's plain and Ctrl entries (32 with the defaults)
  const t = buildKeyTable(s); expect(t).toHaveLength(n + 3);
  expect(t.slice(n)).toEqual([{ key: 'home', mods: MOD_CTRL, numLockOff: false }, { key: 'f13', mods: 0, numLockOff: false }, { key: 'f20', mods: 0, numLockOff: false }]);
  expect(buildKeyTable({ ...s, macroKeys: false }).some((e) => !e.key.startsWith('kp:'))).toBe(false);
  expect(buildKeyTable(rules(true)).some((e) => !e.key.startsWith('kp:'))).toBe(false); // nothing assigned, nothing asked for
});
// Beyond the plan: the macro keys do not depend on any keypad key being captured.
test('with no keypad key assigned, the assigned macro keys are the whole table', () => {
  const d = DEFAULT_SETTINGS;
  const none = {
    musicKeys: Object.fromEntries(Object.keys(d.musicKeys).map((k) => [k, 'none'])) as typeof d.musicKeys,
    musicStarKeys: Object.fromEntries(Object.keys(d.musicStarKeys).map((k) => [k, 'none'])) as typeof d.musicStarKeys,
    musicEnterKeys: Object.fromEntries(Object.keys(d.musicEnterKeys).map((k) => [k, 'none'])) as typeof d.musicEnterKeys,
  };
  const s = { ...rules(true), ...none, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, home: 'clutch' as const, f24: 'reset_all' as const } };
  expect(buildKeyTable(s)).toEqual([{ key: 'home', mods: MOD_CTRL, numLockOff: false }, { key: 'f24', mods: 0, numLockOff: false }]);
  expect(buildKeyTable({ ...s, macroKeys: false })).toEqual([]);
});
