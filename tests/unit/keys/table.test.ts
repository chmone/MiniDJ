import { expect, test } from 'vitest';
import { MOD_CTRL } from '../../../src/keys/keyIds'; import { buildKeyTable } from '../../../src/keys/table'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const rules = (macroKeys = false) => ({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicStarKeys: DEFAULT_SETTINGS.musicStarKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys });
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
